package ma.infraguard.audit;

import java.util.UUID;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;

@Component
@ConditionalOnProperty(name="infraguard.storage.minio.enabled",havingValue="true")
class EvidenceArchive {
    private static final Logger LOG=LoggerFactory.getLogger(EvidenceArchive.class);
    private final JdbcTemplate db;
    private final TransactionTemplate tx;
    private final EvidenceStore.Objects storage;
    record Pending(UUID owner,UUID id,String mime,String hash,byte[] content) {}
    enum Result { EMPTY, STORED, RETRY }

    EvidenceArchive(JdbcTemplate db,PlatformTransactionManager manager,EvidenceStore.Objects storage) {
        this.db=db;this.tx=new TransactionTemplate(manager);this.storage=storage;
    }

    @Scheduled(initialDelayString="${infraguard.storage.minio.delay-ms:10000}",
               fixedDelayString="${infraguard.storage.minio.delay-ms:10000}")
    public void archive() {
        for(var kind:EvidenceStore.Kind.values()) {
            for(int i=0;i<4;i++) if(archiveOne(kind)!=Result.STORED)break;
        }
    }

    Result archiveOne(EvidenceStore.Kind kind) {
        return tx.execute(status->{
            var row=db.query("""
                select %1$s,id,media_type,sha256,content from %2$s
                where object_key is null and (storage_attempted_at is null or storage_attempted_at < now()-interval '1 minute')
                order by received_at,id limit 1 for update skip locked
                """.formatted(kind.ownerColumn,kind.table),(r,i)->new Pending(r.getObject(1,UUID.class),
                    r.getObject(2,UUID.class),r.getString(3),r.getString(4),r.getBytes(5))).stream().findFirst().orElse(null);
            if(row==null)return Result.EMPTY;
            String key=kind.key(row.owner,row.id,row.hash);
            try {
                if(!InspectionApi.digest(row.content).equals(row.hash))throw new java.io.IOException("Staging integrity check failed");
                storage.put(key,row.mime,row.content);
                EvidenceStore.verified(storage,key,row.hash);
            }catch(Exception e) {
                if(e instanceof InterruptedException)Thread.currentThread().interrupt();
                db.update("update "+kind.table+" set storage_attempted_at=now() where "+kind.ownerColumn+"=? and id=?",
                    row.owner,row.id);
                LOG.warn("Evidence archival deferred for {} ({})",kind,e.getClass().getSimpleName());
                return Result.RETRY;
            }
            db.update("update "+kind.table+" set object_key=?,content=null,storage_attempted_at=null where "+kind.ownerColumn+"=? and id=?",
                key,row.owner,row.id);
            return Result.STORED;
        });
    }
}
