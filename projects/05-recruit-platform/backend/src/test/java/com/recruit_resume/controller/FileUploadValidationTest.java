package com.recruit_resume.controller;

import com.recruit_resume.support.SecurityIntegrationTestSupport;
import org.junit.jupiter.api.Test;
import org.springframework.http.MediaType;
import org.springframework.mock.web.MockMultipartFile;

import javax.imageio.ImageIO;
import java.awt.image.BufferedImage;
import java.io.ByteArrayOutputStream;

import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.multipart;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/**
 * P1-8：上传不能只校验非空和调用方声明的 businessType。
 *
 * <p>修复前任意内容都能伪装成图片/PDF/Word 上传；现在扩展名、MIME、文件魔数
 * 三者必须一致，且业务类型有各自的允许列表。
 */
class FileUploadValidationTest extends SecurityIntegrationTestSupport {

    @Test
    void rejectsTextPretendingToBePng() throws Exception {
        long userId = insertUser("upload_fake_png", "STUDENT");
        MockMultipartFile file = new MockMultipartFile(
                "file", "avatar.png", "image/png", "not a real image".getBytes());

        mockMvc.perform(multipart("/api/files/upload")
                        .file(file)
                        .param("businessType", "AVATAR")
                        .header("Authorization", tokenFor(userId)))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value(400));
    }

    @Test
    void rejectsMismatchedMimeType() throws Exception {
        long userId = insertUser("upload_bad_mime", "STUDENT");
        MockMultipartFile file = new MockMultipartFile(
                "file", "avatar.png", "application/pdf", pngBytes());

        mockMvc.perform(multipart("/api/files/upload")
                        .file(file)
                        .param("businessType", "AVATAR")
                        .header("Authorization", tokenFor(userId)))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value(400));
    }

    @Test
    void rejectsExtensionNotAllowedForBusinessType() throws Exception {
        long userId = insertUser("upload_bad_ext", "STUDENT");
        MockMultipartFile file = new MockMultipartFile(
                "file", "avatar.pdf", "application/pdf", pdfBytes());

        mockMvc.perform(multipart("/api/files/upload")
                        .file(file)
                        .param("businessType", "AVATAR")
                        .header("Authorization", tokenFor(userId)))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value(400));
    }

    @Test
    void acceptsRealPngAvatar() throws Exception {
        long userId = insertUser("upload_ok_png", "STUDENT");
        MockMultipartFile file = new MockMultipartFile(
                "file", "avatar.png", "image/png", pngBytes());

        mockMvc.perform(multipart("/api/files/upload")
                        .file(file)
                        .param("businessType", "AVATAR")
                        .header("Authorization", tokenFor(userId)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.code").value(200));
    }

    @Test
    void acceptsRealPdfResume() throws Exception {
        long userId = insertUser("upload_ok_pdf", "STUDENT");
        MockMultipartFile file = new MockMultipartFile(
                "file", "resume.pdf", "application/pdf", pdfBytes());

        mockMvc.perform(multipart("/api/files/upload")
                        .file(file)
                        .param("businessType", "RESUME")
                        .header("Authorization", tokenFor(userId)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.code").value(200));
    }

    private byte[] pngBytes() throws Exception {
        BufferedImage image = new BufferedImage(1, 1, BufferedImage.TYPE_INT_RGB);
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        ImageIO.write(image, "png", out);
        return out.toByteArray();
    }

    private byte[] pdfBytes() {
        return "%PDF-1.4\n1 0 obj\n<< /Type /Catalog >>\nendobj\ntrailer\n<< /Root 1 0 R >>\n%%EOF\n"
                .getBytes();
    }
}
