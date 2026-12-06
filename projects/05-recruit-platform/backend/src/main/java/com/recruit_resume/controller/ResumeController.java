package com.recruit_resume.controller;

import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import com.recruit_resume.common.BusinessException;
import com.recruit_resume.common.Result;
import com.recruit_resume.common.ResultCode;
import com.recruit_resume.dto.GenerateResumeRequest;
import com.recruit_resume.dto.GeneratedResumeResponse;
import com.recruit_resume.dto.ResumeGenerationContextResponse;
import com.recruit_resume.entity.Resume;
import com.recruit_resume.entity.ResumeSnapshot;
import com.recruit_resume.entity.ResumeTemplate;
import com.recruit_resume.security.CurrentUser;
import com.recruit_resume.security.CurrentUserContext;
import com.recruit_resume.service.FileReferenceValidator;
import com.recruit_resume.service.FileResourceService;
import com.recruit_resume.service.ResumeGenerationService;
import com.recruit_resume.service.ResumeSnapshotService;
import com.recruit_resume.service.ResumeService;
import com.recruit_resume.service.ResumeTemplateService;
import com.recruit_resume.service.StudentProfileResolver;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.util.List;
import java.util.Map;
import java.util.Objects;

@RestController
@RequestMapping("/api/student/resumes")
public class ResumeController extends BaseCrudController<Resume> {

    private final ResumeService service;
    private final FileResourceService fileResourceService;
    private final FileReferenceValidator fileReferenceValidator;
    private final StudentProfileResolver studentProfileResolver;
    private final ResumeGenerationService resumeGenerationService;
    private final ResumeTemplateService resumeTemplateService;
    private final ResumeSnapshotService resumeSnapshotService;

    public ResumeController(
            ResumeService service,
            FileResourceService fileResourceService,
            FileReferenceValidator fileReferenceValidator,
            StudentProfileResolver studentProfileResolver,
            ResumeGenerationService resumeGenerationService,
            ResumeTemplateService resumeTemplateService,
            ResumeSnapshotService resumeSnapshotService
    ) {
        super(service);
        this.service = service;
        this.fileResourceService = fileResourceService;
        this.fileReferenceValidator = fileReferenceValidator;
        this.studentProfileResolver = studentProfileResolver;
        this.resumeGenerationService = resumeGenerationService;
        this.resumeTemplateService = resumeTemplateService;
        this.resumeSnapshotService = resumeSnapshotService;
    }

    @Override
    protected boolean isOwnedBy(Resume entity, CurrentUser user) {
        if (entity.getStudentId() == null) {
            return false;
        }
        return entity.getStudentId().equals(studentProfileResolver.getOrCreateCurrentStudentProfile().getId());
    }

    /**
     * 创建简历：studentId 由服务端按当前登录学生填；fileId 必须是本人上传的 RESUME 文件。
     */
    @Override
    protected Resume prepareCreate(Resume body) {
        Long profileId = studentProfileResolver.getOrCreateCurrentStudentProfile().getId();
        fileReferenceValidator.requireOwned(body.getFileId(), "RESUME");
        body.setId(null);
        body.setStudentId(profileId);
        body.setFileUrl(null);
        return body;
    }

    /**
     * 更新简历：studentId 不可改；换绑 fileId 时重新校验归属与类型。
     */
    @Override
    protected void applyEditableFields(Resume existing, Resume incoming) {
        rejectProtectedChange(incoming.getId(), existing.getId(), "id");
        rejectProtectedChange(incoming.getStudentId(), existing.getStudentId(), "studentId");
        if (incoming.getFileId() != null && !Objects.equals(incoming.getFileId(), existing.getFileId())) {
            fileReferenceValidator.requireOwned(incoming.getFileId(), "RESUME");
            existing.setFileId(incoming.getFileId());
        }
        if (incoming.getResumeName() != null) existing.setResumeName(incoming.getResumeName());
        if (incoming.getResumeType() != null) existing.setResumeType(incoming.getResumeType());
        if (incoming.getTargetPosition() != null) existing.setTargetPosition(incoming.getTargetPosition());
        if (incoming.getSchool() != null) existing.setSchool(incoming.getSchool());
        if (incoming.getMajor() != null) existing.setMajor(incoming.getMajor());
        if (incoming.getEducationLevel() != null) existing.setEducationLevel(incoming.getEducationLevel());
        if (incoming.getGraduationDate() != null) existing.setGraduationDate(incoming.getGraduationDate());
        if (incoming.getSkillTags() != null) existing.setSkillTags(incoming.getSkillTags());
    }

    @DeleteMapping("/{id}")
    public Result<Void> delete(@PathVariable Long id) {
        Resume resume = service.getById(id);
        if (resume == null) {
            throw new BusinessException(ResultCode.NOT_FOUND);
        }
        Long profileId = studentProfileResolver.getOrCreateCurrentStudentProfile().getId();
        if (!profileId.equals(resume.getStudentId())) {
            throw new BusinessException(ResultCode.FORBIDDEN);
        }
        service.removeById(id);
        return Result.success();
    }

    @GetMapping("/templates")
    public Result<List<ResumeTemplate>> templates() {
        return Result.success(resumeTemplateService.listActiveTemplates());
    }

    @GetMapping("/generation-context")
    public Result<ResumeGenerationContextResponse> generationContext() {
        if (!"STUDENT".equals(CurrentUserContext.role())) {
            throw new BusinessException(ResultCode.FORBIDDEN);
        }
        return Result.success(resumeGenerationService.buildContextForCurrentStudent());
    }

    @PostMapping("/generate")
    public Result<GeneratedResumeResponse> generate(@RequestBody(required = false) GenerateResumeRequest request) {
        if (!"STUDENT".equals(CurrentUserContext.role())) {
            throw new BusinessException(ResultCode.FORBIDDEN);
        }
        if (request == null) {
            return Result.success(resumeGenerationService.generateForCurrentStudent());
        }
        return Result.success(resumeGenerationService.generateForCurrentStudent(request));
    }

    @GetMapping("/{id}/snapshot")
    public Result<ResumeSnapshot> snapshot(@PathVariable Long id) {
        return Result.success(resumeSnapshotService.getByResumeIdForCurrentStudent(id));
    }

    @GetMapping("/by-student")
    public Result<List<Resume>> listByStudent(@RequestParam Long studentId) {
        if (!CurrentUserContext.isAdmin()) {
            studentId = studentProfileResolver.getOrCreateCurrentStudentProfile().getId();
        }
        List<Resume> resumes = service.list(new LambdaQueryWrapper<Resume>()
                .eq(Resume::getStudentId, studentId));
        // 批量装文件地址：原来是每条简历查一次 file_resource（N 条 = N 次查询）
        Map<Long, String> fileUrls = fileResourceService.fileUrlsByIds(
                resumes.stream().map(Resume::getFileId).toList());
        resumes.forEach(resume -> {
            String url = resume.getFileId() == null ? null : fileUrls.get(resume.getFileId());
            if (url != null) {
                resume.setFileUrl(url);
            }
        });
        return Result.success(resumes);
    }
}
