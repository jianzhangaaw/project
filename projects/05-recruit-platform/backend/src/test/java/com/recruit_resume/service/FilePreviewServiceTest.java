package com.recruit_resume.service;

import com.recruit_resume.common.BusinessException;
import com.recruit_resume.config.FilePreviewProperties;
import com.recruit_resume.entity.FileResource;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.springframework.mock.web.MockHttpServletResponse;

import java.nio.file.Files;
import java.nio.file.Path;

import static org.junit.jupiter.api.Assertions.assertArrayEquals;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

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
