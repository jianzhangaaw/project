package com.recruit_resume.service;

import com.recruit_resume.common.BusinessException;
import com.recruit_resume.config.FilePreviewProperties;
import com.recruit_resume.entity.FileResource;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.springframework.mock.web.MockHttpServletResponse;

import java.nio.file.Files;
import java.nio.file.Path;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicInteger;

import static org.junit.jupiter.api.Assertions.assertArrayEquals;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

class FilePreviewServiceTest {

    @TempDir
    Path tempDir;

    @Test
    void writesPdfPreviewInline() throws Exception {
        byte[] pdfBytes = "%PDF-1.4\nfake resume".getBytes();
        Path pdf = tempDir.resolve("resume.pdf");
        Files.write(pdf, pdfBytes);
        FileResource resource = fileResource("resume.pdf", "application/pdf", pdf);
        FilePreviewProperties properties = properties("missing-soffice");
        FilePreviewService service = new FilePreviewService(properties, new DocumentConversionService(properties));
        MockHttpServletResponse response = new MockHttpServletResponse();

        service.writePreview(resource, response);

        assertEquals("application/pdf", response.getContentType());
        assertTrue(response.getHeader("Content-Disposition").startsWith("inline;"));
        assertArrayEquals(pdfBytes, response.getContentAsByteArray());
    }

    @Test
    void wordPreviewReportsLibreOfficeConfigurationError() throws Exception {
        Path docx = tempDir.resolve("resume.docx");
        Files.writeString(docx, "fake word file");
        FileResource resource = fileResource(
                "resume.docx",
                "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
                docx
        );
        FilePreviewProperties properties = properties("missing-soffice");
        FilePreviewService service = new FilePreviewService(properties, new DocumentConversionService(properties));
        MockHttpServletResponse response = new MockHttpServletResponse();

        BusinessException exception = assertThrows(
                BusinessException.class,
                () -> service.writePreview(resource, response)
        );

        assertEquals("Word 简历在线预览服务未配置或不可用，请联系管理员安装 LibreOffice", exception.getMessage());
    }

    @Test
    void wordPreviewUsesIsolatedLibreOfficeProfile() throws Exception {
        Path docx = tempDir.resolve("resume.docx");
        Files.writeString(docx, "fake word file");
        Path argLog = tempDir.resolve("soffice-args.txt");
        Path fakeSoffice = tempDir.resolve("fake-soffice.cmd");
        Path cacheDir = tempDir.resolve("preview-cache");
        Files.writeString(fakeSoffice, """
                @echo off
                echo %* > "__ARG_LOG__"
                for /d %%D in ("__CACHE_DIR__\\word-preview-*") do echo fake pdf > "%%D\\resume.pdf"
                exit /b 0
                """.replace("__ARG_LOG__", argLog.toString())
                .replace("__CACHE_DIR__", cacheDir.toString()));
        FileResource resource = fileResource("resume.docx", "docx", docx);
        FilePreviewProperties properties = properties(fakeSoffice.toString());
        FilePreviewService service = new FilePreviewService(properties, new DocumentConversionService(properties));
        MockHttpServletResponse response = new MockHttpServletResponse();

        service.writePreview(resource, response);

        assertEquals("application/pdf", response.getContentType());
        assertTrue(Files.readString(argLog).contains("-env:UserInstallation=file:///"));
    }

    @Test
    void rejectsOversizedLocalFile() throws Exception {
        byte[] data = new byte[4096];
        Path big = tempDir.resolve("big.pdf");
        Files.write(big, data);
        FileResource resource = fileResource("big.pdf", "application/pdf", big);
        FilePreviewProperties properties = properties("missing-soffice");
        properties.setMaxBytes(1024);
        FilePreviewService service = new FilePreviewService(properties, new DocumentConversionService(properties));

        assertThrows(BusinessException.class,
                () -> service.writePreview(resource, new MockHttpServletResponse()));
    }

    @Test
    void rejectsOversizedHttpResponseBeforeReadingBody() throws Exception {
        com.sun.net.httpserver.HttpServer server = com.sun.net.httpserver.HttpServer.create(
                new java.net.InetSocketAddress("127.0.0.1", 0), 0);
        server.createContext("/big.pdf", exchange -> {
            // 只声明超大的 Content-Length，不真的写 1MB 数据，避免测试进程被服务端写阻塞。
            exchange.sendResponseHeaders(200, 999_999);
            exchange.close();
        });
        server.start();
        try {
            int port = server.getAddress().getPort();
            FileResource resource = new FileResource();
            resource.setId(9L);
            resource.setFileName("big.pdf");
            resource.setFileType("pdf");
            resource.setFileUrl("http://127.0.0.1:" + port + "/big.pdf");
            FilePreviewProperties properties = properties("missing-soffice");
            properties.setMaxBytes(1024);
            FilePreviewService service = new FilePreviewService(properties, new DocumentConversionService(properties));

            assertThrows(BusinessException.class,
                    () -> service.writePreview(resource, new MockHttpServletResponse()));
        } finally {
            server.stop(0);
        }
    }

    @Test
    void timesOutOnSlowHttpServer() throws Exception {
        com.sun.net.httpserver.HttpServer server = com.sun.net.httpserver.HttpServer.create(
                new java.net.InetSocketAddress("127.0.0.1", 0), 0);
        server.createContext("/slow.pdf", exchange -> {
            try {
                Thread.sleep(800);
            } catch (InterruptedException ignored) {
                Thread.currentThread().interrupt();
            }
            exchange.sendResponseHeaders(200, 0);
            exchange.close();
        });
        server.start();
        try {
            int port = server.getAddress().getPort();
            FileResource resource = new FileResource();
            resource.setId(10L);
            resource.setFileName("slow.pdf");
            resource.setFileType("pdf");
            resource.setFileUrl("http://127.0.0.1:" + port + "/slow.pdf");
            FilePreviewProperties properties = properties("missing-soffice");
            properties.setReadTimeoutMillis(200);
            FilePreviewService service = new FilePreviewService(properties, new DocumentConversionService(properties));

            BusinessException exception = assertThrows(BusinessException.class,
                    () -> service.writePreview(resource, new MockHttpServletResponse()));
            assertTrue(exception.getMessage().contains("超时"));
        } finally {
            server.stop(0);
        }
    }

    @Test
    void rejectsUnsupportedUrlScheme() throws Exception {
        FileResource resource = new FileResource();
        resource.setId(11L);
        resource.setFileName("remote.pdf");
        resource.setFileType("pdf");
        resource.setFileUrl("ftp://example.com/remote.pdf");
        FilePreviewProperties properties = properties("missing-soffice");
        FilePreviewService service = new FilePreviewService(properties, new DocumentConversionService(properties));

        assertThrows(BusinessException.class,
                () -> service.writePreview(resource, new MockHttpServletResponse()));
    }

    @Test
    void concurrentPreviewOfSameFileConvertsOnlyOnce() throws Exception {
        Path docx = tempDir.resolve("resume.docx");
        Files.writeString(docx, "fake word file");
        FileResource resource = fileResource("resume.docx", "docx", docx);
        Path cacheDir = tempDir.resolve("cache");
        FilePreviewProperties properties = properties("missing-soffice");
        properties.setCacheDir(cacheDir.toString());

        DocumentConversionService conversion = mock(DocumentConversionService.class);
        AtomicInteger conversions = new AtomicInteger();
        CountDownLatch firstEntered = new CountDownLatch(1);
        CountDownLatch release = new CountDownLatch(1);
        when(conversion.convertWordToPdf(any(), any())).thenAnswer(invocation -> {
            conversions.incrementAndGet();
            firstEntered.countDown();
            // 阻塞到两个调用方都就位后再生成，确保第二个请求真的落到锁上
            release.await(5, TimeUnit.SECONDS);
            Path outputDir = invocation.getArgument(1);
            Path pdf = outputDir.resolve("resume.pdf");
            Files.write(pdf, "%PDF-1.4 concurrent".getBytes());
            return pdf;
        });
        FilePreviewService service = new FilePreviewService(properties, conversion);

        ExecutorService pool = Executors.newFixedThreadPool(2);
        MockHttpServletResponse first = new MockHttpServletResponse();
        MockHttpServletResponse second = new MockHttpServletResponse();
        try {
            Future<?> a = pool.submit(() -> {
                service.writePreview(resource, first);
                return null;
            });
            assertTrue(firstEntered.await(10, TimeUnit.SECONDS), "第一次转换没有开始");
            Future<?> b = pool.submit(() -> {
                service.writePreview(resource, second);
                return null;
            });
            Thread.sleep(200); // 让第二个线程进入锁等待（断言与它无关）
            release.countDown();
            a.get(20, TimeUnit.SECONDS);
            b.get(20, TimeUnit.SECONDS);
        } finally {
            pool.shutdownNow();
        }

        assertEquals(1, conversions.get(), "同一文件并发预览只应转换一次");
        assertArrayEquals(first.getContentAsByteArray(), second.getContentAsByteArray());
        assertEquals(0, conversionLockCount(service), "转换完成后锁表必须清空");
    }

    @Test
    void failedConversionReleasesLockAndAllowsRetry() throws Exception {
        Path docx = tempDir.resolve("resume.docx");
        Files.writeString(docx, "fake word file");
        FileResource resource = fileResource("resume.docx", "docx", docx);
        FilePreviewProperties properties = properties("missing-soffice");
        properties.setCacheDir(tempDir.resolve("cache-retry").toString());

        DocumentConversionService conversion = mock(DocumentConversionService.class);
        AtomicInteger conversions = new AtomicInteger();
        when(conversion.convertWordToPdf(any(), any())).thenAnswer(invocation -> {
            if (conversions.incrementAndGet() == 1) {
                throw new BusinessException("Word 简历转换 PDF 失败，请稍后重试");
            }
            Path outputDir = invocation.getArgument(1);
            Path pdf = outputDir.resolve("resume.pdf");
            Files.write(pdf, "%PDF-1.4 retry".getBytes());
            return pdf;
        });
        FilePreviewService service = new FilePreviewService(properties, conversion);

        assertThrows(BusinessException.class,
                () -> service.writePreview(resource, new MockHttpServletResponse()));
        assertEquals(0, conversionLockCount(service), "失败后锁必须被清理");

        MockHttpServletResponse retry = new MockHttpServletResponse();
        service.writePreview(resource, retry);

        assertEquals(2, conversions.get());
        assertEquals("application/pdf", retry.getContentType());
        assertEquals(0, conversionLockCount(service));
    }

    @Test
    void existingCacheSkipsConversion() throws Exception {
        Path docx = tempDir.resolve("resume.docx");
        Files.writeString(docx, "fake word file");
        FileResource resource = fileResource("resume.docx", "docx", docx);
        Path cacheDir = tempDir.resolve("cache-hit");
        Files.createDirectories(cacheDir);
        Files.write(cacheDir.resolve(resource.getId() + ".pdf"), "%PDF-1.4 cached".getBytes());
        FilePreviewProperties properties = properties("missing-soffice");
        properties.setCacheDir(cacheDir.toString());

        DocumentConversionService conversion = mock(DocumentConversionService.class);
        FilePreviewService service = new FilePreviewService(properties, conversion);
        MockHttpServletResponse response = new MockHttpServletResponse();

        service.writePreview(resource, response);

        verify(conversion, never()).convertWordToPdf(any(), any());
        assertArrayEquals("%PDF-1.4 cached".getBytes(), response.getContentAsByteArray());
    }

    private int conversionLockCount(FilePreviewService service) throws Exception {
        java.lang.reflect.Field field = FilePreviewService.class.getDeclaredField("conversionLocks");
        field.setAccessible(true);
        return ((java.util.Map<?, ?>) field.get(service)).size();
    }

    private FilePreviewProperties properties(String libreOfficePath) {
        FilePreviewProperties properties = new FilePreviewProperties();
        properties.setLibreOfficePath(libreOfficePath);
        properties.setCacheDir(tempDir.resolve("preview-cache").toString());
        properties.setConvertTimeoutSeconds(1);
        return properties;
    }

    private FileResource fileResource(String fileName, String fileType, Path path) {
        FileResource resource = new FileResource();
        resource.setId(7L);
        resource.setFileName(fileName);
        resource.setFileType(fileType);
        resource.setFileUrl(path.toUri().toString());
        resource.setBusinessType("RESUME");
        return resource;
    }
}
