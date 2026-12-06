package com.recruit_resume.service;

import com.aliyun.oss.OSS;
import com.recruit_resume.common.BusinessException;
import com.recruit_resume.config.OssProperties;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.springframework.beans.factory.ObjectProvider;

import java.io.ByteArrayInputStream;
import java.net.URI;
import java.nio.file.Files;
import java.nio.file.Path;

import static org.junit.jupiter.api.Assertions.assertArrayEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

/**
 * P2-1：生产环境 OSS 故障不能静默降级到本地磁盘。
 *
 * <p>本地降级只在 dev/test（allowLocalFallback=true）允许；默认配置下
 * 云存储不可用必须明确报错，而不是返回一个其他实例读不到的 file: URI。
 */
class OssStorageServiceTest {

    @TempDir
    Path tempDir;

    @Test
    void productionFailsWhenOssIsNotConfigured() {
        OssProperties properties = new OssProperties();
        properties.setLocalDirectory(tempDir.toString());
        OssStorageService service = new OssStorageService(emptyProvider(), properties);

        assertThrows(BusinessException.class,
                () -> service.upload("resume.pdf", "application/pdf", "%PDF-1.4".getBytes()));
    }

    @Test
    void productionFailsWhenOssUploadFails() {
        OSS oss = mock(OSS.class);
        doThrow(new RuntimeException("UserDisable"))
                .when(oss).putObject(eq("disabled-bucket"), any(String.class), any(ByteArrayInputStream.class), any());
        OssProperties properties = properties("disabled-bucket", false);
        OssStorageService service = new OssStorageService(providerOf(oss), properties);

        assertThrows(BusinessException.class,
                () -> service.upload("resume.pdf", "application/pdf", "%PDF-1.4".getBytes()));
    }

    @Test
    void devFallsBackToLocalWhenOssClientUnavailable() throws Exception {
        OssProperties properties = properties(null, true);
        OssStorageService service = new OssStorageService(emptyProvider(), properties);
        byte[] bytes = "%PDF-1.4\nlocal fallback".getBytes();

        String url = service.upload("resume.pdf", "application/pdf", bytes);

        assertTrue(url.startsWith("file:///"));
        Path stored = Path.of(URI.create(url));
        assertTrue(stored.startsWith(tempDir));
        assertTrue(Files.exists(stored));
        assertArrayEquals(bytes, Files.readAllBytes(stored));
    }

    @Test
    void devFallsBackToLocalWhenOssUploadFails() throws Exception {
        OSS oss = mock(OSS.class);
        doThrow(new RuntimeException("UserDisable"))
                .when(oss).putObject(eq("disabled-bucket"), any(String.class), any(ByteArrayInputStream.class), any());
        OssProperties properties = properties("disabled-bucket", true);
        OssStorageService service = new OssStorageService(providerOf(oss), properties);
        byte[] bytes = "%PDF-1.4\nfallback after oss failure".getBytes();

        String url = service.upload("resume.pdf", "application/pdf", bytes);

        assertTrue(url.startsWith("file:///"));
        Path stored = Path.of(URI.create(url));
        assertTrue(stored.startsWith(tempDir));
        assertArrayEquals(bytes, Files.readAllBytes(stored));
    }

    private OssProperties properties(String bucketName, boolean allowLocalFallback) {
        OssProperties properties = new OssProperties();
        properties.setBucketName(bucketName);
        properties.setLocalDirectory(tempDir.toString());
        properties.setAllowLocalFallback(allowLocalFallback);
        return properties;
    }

    @SuppressWarnings("unchecked")
    private ObjectProvider<OSS> emptyProvider() {
        ObjectProvider<OSS> provider = mock(ObjectProvider.class);
        when(provider.getIfAvailable()).thenReturn(null);
        return provider;
    }

    @SuppressWarnings("unchecked")
    private ObjectProvider<OSS> providerOf(OSS oss) {
        ObjectProvider<OSS> provider = mock(ObjectProvider.class);
        when(provider.getIfAvailable()).thenReturn(oss);
        return provider;
    }
}
