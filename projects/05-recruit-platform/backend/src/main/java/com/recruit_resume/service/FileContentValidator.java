package com.recruit_resume.service;

import com.recruit_resume.common.BusinessException;
import org.springframework.stereotype.Component;
import org.springframework.util.StringUtils;
import org.springframework.web.multipart.MultipartFile;

import javax.imageio.ImageIO;
import java.awt.image.BufferedImage;
import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.util.Locale;
import java.util.Map;
import java.util.Set;

/**
 * 上传内容校验（P1-8）。
 *
 * <p>扩展名、客户端 MIME、文件魔数三者必须一致，并且按业务类型限制允许的格式。
 * 只校验非空和调用方声明的 businessType，等于允许任意内容伪装成图片/PDF/Word。
 */
@Component
public class FileContentValidator {

    private static final Map<String, Set<String>> ALLOWED_EXTENSIONS = Map.of(
            // 前端简历上传允许 pdf/doc/docx 与图片扫描件，这里保持一致
            "RESUME", Set.of("pdf", "doc", "docx", "png", "jpg", "jpeg"),
            "AVATAR", Set.of("png", "jpg", "jpeg", "webp"),
            "LOGO", Set.of("png", "jpg", "jpeg", "webp", "gif"),
            "CERTIFICATE", Set.of("pdf", "doc", "docx", "png", "jpg", "jpeg"),
            "TEMPLATE_COVER", Set.of("png", "jpg", "jpeg", "webp")
    );

    private static final Map<String, String> EXPECTED_MIME = Map.of(
            "pdf", "application/pdf",
            "doc", "application/msword",
            "docx", "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
            "png", "image/png",
            "jpg", "image/jpeg",
            "jpeg", "image/jpeg",
            "webp", "image/webp",
            "gif", "image/gif"
    );

    /**
     * 校验并返回规范化后的扩展名（小写，不含点）。
     */
    public String validate(MultipartFile file, String businessType) {
        if (file == null || file.isEmpty()) {
            throw new BusinessException("上传文件不能为空");
        }
        String extension = extensionOf(file.getOriginalFilename());
        if (extension == null) {
            throw new BusinessException("文件缺少扩展名，无法确认文件类型");
        }
        Set<String> allowed = ALLOWED_EXTENSIONS.getOrDefault(businessType, Set.of());
        if (!allowed.contains(extension)) {
            throw new BusinessException("该业务类型不支持 ." + extension + " 文件");
        }
        String expectedMime = EXPECTED_MIME.get(extension);
        String clientMime = normalizeMime(file.getContentType());
        if (StringUtils.hasText(clientMime)
                && !"application/octet-stream".equals(clientMime)
                && !expectedMime.equals(clientMime)
                && !("image/jpeg".equals(expectedMime) && "image/jpg".equals(clientMime))) {
            throw new BusinessException("文件类型与扩展名不一致");
        }

        try {
            byte[] head = readHead(file, 16);
            if (!matchesMagic(extension, head)) {
                throw new BusinessException("文件内容与扩展名不一致");
            }
            if (isImage(extension)) {
                try (InputStream in = file.getInputStream()) {
                    BufferedImage image = ImageIO.read(in);
                    if (image == null || image.getWidth() <= 0 || image.getHeight() <= 0) {
                        throw new BusinessException("图片文件已损坏或无法解码");
                    }
                }
            }
            if ("pdf".equals(extension) && !hasPdfTrailer(file)) {
                throw new BusinessException("PDF 文件结构不完整");
            }
        } catch (IOException ex) {
            throw new BusinessException("读取上传文件失败");
        }
        return extension;
    }

    private String extensionOf(String filename) {
        if (!StringUtils.hasText(filename)) {
            return null;
        }
        int dot = filename.lastIndexOf('.');
        if (dot < 0 || dot == filename.length() - 1) {
            return null;
        }
        String extension = filename.substring(dot + 1).toLowerCase(Locale.ROOT);
        return extension.matches("[a-z0-9]{1,10}") ? extension : null;
    }

    private String normalizeMime(String contentType) {
        if (!StringUtils.hasText(contentType)) {
            return null;
        }
        int semicolon = contentType.indexOf(';');
        String value = semicolon >= 0 ? contentType.substring(0, semicolon) : contentType;
        return value.trim().toLowerCase(Locale.ROOT);
    }

    private byte[] readHead(MultipartFile file, int length) throws IOException {
        try (InputStream in = file.getInputStream()) {
            return in.readNBytes(length);
        }
    }

    private boolean matchesMagic(String extension, byte[] head) {
        return switch (extension) {
            case "pdf" -> startsWith(head, new int[]{0x25, 0x50, 0x44, 0x46, 0x2D}); // %PDF-
            case "png" -> startsWith(head, new int[]{0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A});
            case "jpg", "jpeg" -> startsWith(head, new int[]{0xFF, 0xD8, 0xFF});
            case "webp" -> startsWith(head, new int[]{0x52, 0x49, 0x46, 0x46})
                    && head.length >= 12
                    && head[8] == 'W' && head[9] == 'E' && head[10] == 'B' && head[11] == 'P';
            case "gif" -> startsWith(head, "GIF87a".getBytes(StandardCharsets.US_ASCII))
                    || startsWith(head, "GIF89a".getBytes(StandardCharsets.US_ASCII));
            case "docx" -> startsWith(head, new int[]{0x50, 0x4B, 0x03, 0x04}); // ZIP
            case "doc" -> startsWith(head, new int[]{0xD0, 0xCF, 0x11, 0xE0});
            default -> false;
        };
    }

    private boolean startsWith(byte[] data, int[] magic) {
        if (data.length < magic.length) {
            return false;
        }
        for (int i = 0; i < magic.length; i++) {
            if ((data[i] & 0xFF) != magic[i]) {
                return false;
            }
        }
        return true;
    }

    private boolean startsWith(byte[] data, byte[] magic) {
        if (data.length < magic.length) {
            return false;
        }
        for (int i = 0; i < magic.length; i++) {
            if (data[i] != magic[i]) {
                return false;
            }
        }
        return true;
    }

    private boolean isImage(String extension) {
        return Set.of("png", "jpg", "jpeg", "webp", "gif").contains(extension);
    }

    private boolean hasPdfTrailer(MultipartFile file) throws IOException {
        long size = file.getSize();
        try (InputStream in = file.getInputStream()) {
            in.skipNBytes(Math.max(0, size - 1024));
            String tail = new String(in.readAllBytes(), StandardCharsets.ISO_8859_1);
            return tail.contains("%%EOF");
        }
    }
}
