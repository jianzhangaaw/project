package com.recruit_resume.service;

import com.recruit_resume.common.BusinessException;
import com.recruit_resume.common.ResultCode;
import com.recruit_resume.entity.FileResource;
import com.recruit_resume.security.CurrentUserContext;
import org.springframework.stereotype.Service;

/**
 * 文件引用校验：业务实体（简历、企业 Logo、头像、证书等）引用 fileId 时，
 * 必须确认文件存在、由当前用户上传、且业务类型与用途匹配。
 *
 * <p>原实现只要求请求体里的 fileId 非空，学生可以把别人的 RESUME 文件 ID 绑到自己的
 * 简历上并投递，企业随后就能通过「投递 → 简历 → 文件」的授权链读到原文件。
 */
@Service
public class FileReferenceValidator {

    private final FileResourceService fileResourceService;

    public FileReferenceValidator(FileResourceService fileResourceService) {
        this.fileResourceService = fileResourceService;
    }

    /**
     * @param fileId       业务实体引用的文件 ID，允许为 null（表示不引用）
     * @param businessType 期望的业务类型；null 表示不限类型
     */
    public void requireOwned(Long fileId, String businessType) {
        if (fileId == null) {
            return;
        }
        FileResource file = fileResourceService.getById(fileId);
        if (file == null) {
            throw new BusinessException(ResultCode.NOT_FOUND);
        }
        if (!CurrentUserContext.userId().equals(file.getUploaderId())) {
            throw new BusinessException(ResultCode.FORBIDDEN.getCode(), "不能引用其他用户的文件");
        }
        if (businessType != null && !businessType.equals(file.getBusinessType())) {
            throw new BusinessException(ResultCode.FORBIDDEN.getCode(), "文件类型与用途不匹配");
        }
    }
}
