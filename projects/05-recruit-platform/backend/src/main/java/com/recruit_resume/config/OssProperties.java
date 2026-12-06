package com.recruit_resume.config;

import lombok.Data;
import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.stereotype.Component;

@Data
@Component
@ConfigurationProperties(prefix = "aliyun.oss")
public class OssProperties {

    private String endpoint;
    private String accessKeyId;
    private String accessKeySecret;
    private String bucketName;
    private String urlPrefix;
    private String directory = "resume-platform";
    private String localDirectory = System.getProperty("java.io.tmpdir") + "/recruit-resume-files";

    /**
     * 是否允许在 OSS 不可用时把文件写到本地磁盘。默认 false：
     * 生产环境静默降级会产生其他实例读不到的文件，却仍向用户报告上传成功。
     */
    private boolean allowLocalFallback = false;
}
