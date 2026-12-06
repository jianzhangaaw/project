package com.recruit_resume.config;

import lombok.Data;
import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.stereotype.Component;

import java.nio.file.Path;

@Data
@Component
@ConfigurationProperties(prefix = "file.preview")
public class FilePreviewProperties {

    private String libreOfficePath = "soffice";
    private String cacheDir = Path.of(System.getProperty("java.io.tmpdir"), "recruit-resume-preview").toString();
    private long convertTimeoutSeconds = 60;

    /** 连接远端文件的超时（毫秒）。 */
    private int connectTimeoutMillis = 5000;
    /** 读取远端文件的超时（毫秒）。 */
    private int readTimeoutMillis = 15000;
    /** 单个文件允许预览的最大字节数，超过即拒绝，避免无上限 transferTo 拖垮内存/磁盘。 */
    private long maxBytes = 20L * 1024 * 1024;
}
