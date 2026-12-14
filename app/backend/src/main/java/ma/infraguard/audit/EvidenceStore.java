package ma.infraguard.audit;

import java.util.UUID;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Component;

@Component
class EvidenceStore {
    static final int MAX_BYTES=8*1024*1024;
    enum Kind {
        INSPECTION("audit_photo","mission_id","inspections"),
        WORK("audit_work_evidence","work_id","interventions");
        final String table,ownerColumn,prefix;
        Kind(String table,String ownerColumn,String prefix) {
            this.table=table;this.ownerColumn=ownerColumn;this.prefix=prefix;
        }
        String key(UUID owner,UUID photo,String hash) {
            return prefix+"/"+owner+"/"+photo+"/"+hash;
        }
    }
    interface Objects {
        void put(String key,String mime,byte[] bytes) throws Exception;
        byte[] get(String key) throws Exception;
    }
    private final ObjectProvider<Objects> clients;
    EvidenceStore(ObjectProvider<Objects> clients) {this.clients=clients;}

    byte[] read(byte[] staged,String objectKey,String expectedDigest) {
        if(staged!=null)return staged;
        Objects store=clients.getIfAvailable();
        if(store!=null && objectKey!=null) {
            try {return verified(store,objectKey,expectedDigest);}
            catch(Exception e){if(e instanceof InterruptedException)Thread.currentThread().interrupt();}
        }
        throw MissionApi.problem(HttpStatus.SERVICE_UNAVAILABLE,"evidence_storage_unavailable");
    }
    static byte[] verified(Objects storage,String key,String expectedDigest) throws Exception {
        byte[] bytes=storage.get(key);
        if(bytes.length==0||bytes.length>MAX_BYTES||!InspectionApi.digest(bytes).equals(expectedDigest))
            throw new java.io.IOException("Evidence integrity check failed");
        return bytes;
    }
}
