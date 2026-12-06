package com.recruit_resume.controller;

import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import com.recruit_resume.common.Result;
import com.recruit_resume.entity.FileResource;
import com.recruit_resume.entity.StudentExperience;
import com.recruit_resume.security.CurrentUser;
import com.recruit_resume.security.CurrentUserContext;
import com.recruit_resume.service.FileReferenceValidator;
import com.recruit_resume.service.FileResourceService;
import com.recruit_resume.service.StudentProfileResolver;
import com.recruit_resume.service.StudentExperienceService;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.util.List;

@RestController
@RequestMapping("/api/student/experiences")
public class StudentExperienceController extends BaseCrudController<StudentExperience> {

    private final StudentExperienceService service;
    private final FileResourceService fileResourceService;
    private final FileReferenceValidator fileReferenceValidator;
    private final StudentProfileResolver studentProfileResolver;

    public StudentExperienceController(
            StudentExperienceService service,
            FileResourceService fileResourceService,
            FileReferenceValidator fileReferenceValidator,
            StudentProfileResolver studentProfileResolver
    ) {
        super(service);
        this.service = service;
        this.fileResourceService = fileResourceService;
        this.fileReferenceValidator = fileReferenceValidator;
        this.studentProfileResolver = studentProfileResolver;
    }

    @Override
    protected boolean isOwnedBy(StudentExperience entity, CurrentUser user) {
        if (entity.getStudentId() == null) {
            return false;
        }
        return entity.getStudentId().equals(studentProfileResolver.getOrCreateCurrentStudentProfile().getId());
    }

    @PostMapping
    public Result<StudentExperience> create(@RequestBody StudentExperience body) {
        fileReferenceValidator.requireOwned(body.getFileId(), "CERTIFICATE");
        body.setId(null);
        body.setStudentId(studentProfileResolver.getOrCreateCurrentStudentProfile().getId());
        service.save(body);
        return Result.success(body);
    }

    @Override
    protected void applyEditableFields(StudentExperience existing, StudentExperience incoming) {
        rejectProtectedChange(incoming.getId(), existing.getId(), "id");
        rejectProtectedChange(incoming.getStudentId(), existing.getStudentId(), "studentId");
        if (incoming.getFileId() != null && !incoming.getFileId().equals(existing.getFileId())) {
            fileReferenceValidator.requireOwned(incoming.getFileId(), "CERTIFICATE");
            existing.setFileId(incoming.getFileId());
        }
        if (incoming.getExperienceType() != null) existing.setExperienceType(incoming.getExperienceType());
        if (incoming.getTitle() != null) existing.setTitle(incoming.getTitle());
        if (incoming.getTimeRange() != null) existing.setTimeRange(incoming.getTimeRange());
        if (incoming.getRoleName() != null) existing.setRoleName(incoming.getRoleName());
        if (incoming.getDescription() != null) existing.setDescription(incoming.getDescription());
        if (incoming.getSortOrder() != null) existing.setSortOrder(incoming.getSortOrder());
    }

    @GetMapping("/by-student")
    public Result<List<StudentExperience>> listByStudent(@RequestParam Long studentId) {
        if (!CurrentUserContext.isAdmin()) {
            studentId = studentProfileResolver.getOrCreateCurrentStudentProfile().getId();
        }
        List<StudentExperience> experiences = service.list(new LambdaQueryWrapper<StudentExperience>()
                .eq(StudentExperience::getStudentId, studentId)
                .orderByAsc(StudentExperience::getSortOrder));
        experiences.forEach(experience -> {
            if (experience.getFileId() != null) {
                FileResource file = fileResourceService.getById(experience.getFileId());
                if (file != null) {
                    experience.setFileUrl(file.getFileUrl());
                }
            }
        });
        return Result.success(experiences);
    }
}
