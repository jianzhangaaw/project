package com.recruit_resume.controller;

import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import com.recruit_resume.common.BusinessException;
import com.recruit_resume.common.Result;
import com.recruit_resume.common.ResultCode;
import com.recruit_resume.dto.FileUploadResponse;
import com.recruit_resume.entity.Company;
import com.recruit_resume.entity.FileResource;
import com.recruit_resume.entity.JobApplication;
import com.recruit_resume.entity.Resume;
import com.recruit_resume.security.CurrentUserContext;
import com.recruit_resume.service.CompanyService;
import com.recruit_resume.service.FileContentValidator;
import com.recruit_resume.service.FilePreviewService;
import com.recruit_resume.service.FileResourceService;
import com.recruit_resume.service.JobApplicationService;
import com.recruit_resume.service.OssStorageService;
import com.recruit_resume.service.ResumeService;
import jakarta.servlet.http.HttpServletResponse;
import lombok.extern.slf4j.Slf4j;
import org.springframework.util.StringUtils;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.multipart.MultipartFile;

import java.io.IOException;
import java.util.List;
import java.util.Locale;
import java.util.Set;

@Slf4j
@RestController
@RequestMapping("/api/files")
public class FileResourceController {

    private static final Set<String> BUSINESS_TYPES = Set.of("RESUME", "AVATAR", "LOGO", "CERTIFICATE", "TEMPLATE_COVER");

    private final FileResourceService fileResourceService;
    private final OssStorageService ossStorageService;
    private final FilePreviewService filePreviewService;
    private final FileContentValidator fileContentValidator;
    private final ResumeService resumeService;
    private final JobApplicationService jobApplicationService;
    private final CompanyService companyService;

    public FileResourceController(
            FileResourceService fileResourceService,
            OssStorageService ossStorageService,
            FilePreviewService filePreviewService,
            FileContentValidator fileContentValidator,
            ResumeService resumeService,
            JobApplicationService jobApplicationService,
            CompanyService companyService
    ) {
        this.fileResourceService = fileResourceService;
        this.ossStorageService = ossStorageService;
        this.filePreviewService = filePreviewService;
        this.fileContentValidator = fileContentValidator;
        this.resumeService = resumeService;
        this.jobApplicationService = jobApplicationService;
        this.companyService = companyService;
    }

    @PostMapping("/upload")
    public Result<FileUploadResponse> upload(
            @RequestParam(required = false) String businessType,
            @RequestParam(required = false) String bizType,
            @RequestParam MultipartFile file
    ) throws IOException {
        String resolvedBusinessType = StringUtils.hasText(businessType) ? businessType : bizType;
        validateUpload(file, resolvedBusinessType);
        String fileType = fileContentValidator.validate(file, resolvedBusinessType);

        String url = ossStorageService.upload(file);
        FileResource resource = new FileResource();
        resource.setUploaderId(CurrentUserContext.userId());
        resource.setBusinessType(resolvedBusinessType);
        resource.setFileName(file.getOriginalFilename());
        resource.setFileType(fileType);
        resource.setFileSize(file.getSize());
        resource.setFileUrl(url);
        fileResourceService.save(resource);
        log.info("文件上传成功: id={}, fileName={}, size={} bytes, type={}, uploaderId={}",
                resource.getId(), resource.getFileName(), resource.getFileSize(),
                resolvedBusinessType, CurrentUserContext.userId());
        return Result.success(new FileUploadResponse(resource.getId(), resource.getFileName(), resource.getFileUrl()));
    }

    @GetMapping("/{id}")
    public Result<FileResource> get(@PathVariable Long id) {
        return Result.success(getAccessibleFile(id));
    }

    @GetMapping("/{id}/preview")
    public void preview(@PathVariable Long id, HttpServletResponse response) throws IOException {
        FileResource resource = getAccessibleFile(id);
        filePreviewService.writePreview(resource, response);
    }

    @GetMapping("/{id}/download")
    public void download(@PathVariable Long id, HttpServletResponse response) throws IOException {
        redirectToFile(id, response);
    }

    private void validateUpload(MultipartFile file, String businessType) {
        if (file == null || file.isEmpty()) {
            throw new BusinessException("上传文件不能为空");
        }
        if (!StringUtils.hasText(businessType) || !BUSINESS_TYPES.contains(businessType)) {
            throw new BusinessException("文件业务类型只能是 RESUME、AVATAR、LOGO、CERTIFICATE、TEMPLATE_COVER");
        }
    }

    private FileResource getAccessibleFile(Long id) {
        FileResource resource = fileResourceService.getById(id);
        if (resource == null) {
            throw new BusinessException(ResultCode.NOT_FOUND);
        }
        // 管理员和上传者始终有权限
        if (CurrentUserContext.isAdmin() || CurrentUserContext.userId().equals(resource.getUploaderId())) {
            return resource;
        }
        // 企业只能看「投递到自己这里的」简历，不能凭 id 遍历全平台简历
        if ("COMPANY".equals(CurrentUserContext.role())
                && "RESUME".equals(resource.getBusinessType())
                && isResumeAppliedToCurrentCompany(resource)) {
            return resource;
        }
        throw new BusinessException(ResultCode.FORBIDDEN);
    }

    /**
     * 该文件是不是一份「投给了当前企业」的简历。
     * 链路：file_resource.id → resume.file_id → job_application.resume_id + company_id。
     */
    private boolean isResumeAppliedToCurrentCompany(FileResource resource) {
        Company company = companyService.getOne(new LambdaQueryWrapper<Company>()
                .eq(Company::getUserId, CurrentUserContext.userId())
                .last("limit 1"));
        if (company == null) {
            return false;
        }
        List<Resume> resumes = resumeService.list(new LambdaQueryWrapper<Resume>()
                .eq(Resume::getFileId, resource.getId()));
        if (resumes.isEmpty()) {
            return false;
        }
        List<Long> resumeIds = resumes.stream().map(Resume::getId).toList();
        long applied = jobApplicationService.count(new LambdaQueryWrapper<JobApplication>()
                .eq(JobApplication::getCompanyId, company.getId())
                .in(JobApplication::getResumeId, resumeIds));
        return applied > 0;
    }

    private void redirectToFile(Long id, HttpServletResponse response) throws IOException {
        FileResource resource = getAccessibleFile(id);
        if (!StringUtils.hasText(resource.getFileUrl())) {
            throw new BusinessException("文件地址不存在");
        }
        response.sendRedirect(resource.getFileUrl());
    }
}
