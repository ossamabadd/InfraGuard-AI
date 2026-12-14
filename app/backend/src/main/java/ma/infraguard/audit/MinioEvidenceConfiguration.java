package ma.infraguard.audit;

import java.io.ByteArrayInputStream;
import java.net.URI;

import io.minio.GetObjectArgs;
import io.minio.MinioClient;
import io.minio.PutObjectArgs;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.scheduling.annotation.EnableScheduling;

@Configuration(proxyBeanMethods=false)
@EnableScheduling
@ConditionalOnProperty(name="infraguard.storage.minio.enabled",havingValue="true")
class MinioEvidenceConfiguration {
    @Bean
    EvidenceStore.Objects minioObjects(
            @Value("${infraguard.storage.minio.endpoint}") URI endpoint,
            @Value("${infraguard.storage.minio.bucket:infraguard-evidence}") String bucket,
            @Value("${infraguard.storage.minio.region:us-east-1}") String region,
            @Value("${infraguard.storage.minio.access-key}") String accessKey,
            @Value("${infraguard.storage.minio.secret-key}") String secretKey) {
        String host=endpoint.getHost();
        boolean loopback="localhost".equalsIgnoreCase(host)||"127.0.0.1".equals(host)||"[::1]".equals(host);
        if(host==null||endpoint.getUserInfo()!=null||endpoint.getRawQuery()!=null||endpoint.getFragment()!=null
            ||(endpoint.getPath()!=null&&!endpoint.getPath().isEmpty()&&!"/".equals(endpoint.getPath()))
            ||!("https".equalsIgnoreCase(endpoint.getScheme())||(loopback&&"http".equalsIgnoreCase(endpoint.getScheme()))))
            throw new IllegalArgumentException("Object storage requires a clean HTTPS origin (HTTP allowed on localhost only)");
        if(accessKey.isBlank()||secretKey.isBlank()||bucket.isBlank()||region.isBlank())
            throw new IllegalArgumentException("Object storage configuration is incomplete");
        MinioClient client=MinioClient.builder().endpoint(endpoint.toString()).region(region)
            .credentials(accessKey,secretKey).build();
        client.setTimeout(2000,5000,5000);
        return new EvidenceStore.Objects() {
            @Override public void put(String key,String mime,byte[] bytes) throws Exception {
                try(var stream=new ByteArrayInputStream(bytes)) {
                    client.putObject(PutObjectArgs.builder().bucket(bucket).object(key).contentType(mime)
                        .stream(stream,bytes.length,EvidenceStore.MAX_BYTES).build());
                }
            }
            @Override public byte[] get(String key) throws Exception {
                try(var stream=client.getObject(GetObjectArgs.builder().bucket(bucket).object(key).build())) {
                    return stream.readNBytes(EvidenceStore.MAX_BYTES+1);
                }
            }
        };
    }
}
