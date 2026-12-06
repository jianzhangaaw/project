package com.recruit_resume.controller;

import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import com.recruit_resume.common.Result;
import com.recruit_resume.entity.StudentSkill;
import com.recruit_resume.security.CurrentUser;
import com.recruit_resume.security.CurrentUserContext;
import com.recruit_resume.service.FileReferenceValidator;
import com.recruit_resume.service.FileResourceService;
import com.recruit_resume.service.StudentProfileResolver;
import com.recruit_resume.service.StudentSkillService;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.util.List;
import java.util.Map;

@RestController
@RequestMapping("/api/student/skills")
public class StudentSkillController extends BaseCrudController<StudentSkill> {

    private final StudentSkillService service;
    private final FileResourceService fileResourceService;
    private final FileReferenceValidator fileReferenceValidator;
    private final StudentProfileResolver studentProfileResolver;

    public StudentSkillController(
            StudentSkillService service,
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
    protected boolean isOwnedBy(StudentSkill entity, CurrentUser user) {
        if (entity.getStudentId() == null) {
            return false;
        }
        return entity.getStudentId().equals(studentProfileResolver.getOrCreateCurrentStudentProfile().getId());
    }

    @PostMapping
    public Result<StudentSkill> create(@RequestBody StudentSkill body) {
        fileReferenceValidator.requireOwned(body.getFileId(), "CERTIFICATE");
        body.setId(null);
        body.setStudentId(studentProfileResolver.getOrCreateCurrentStudentProfile().getId());
        service.save(body);
        return Result.success(body);
    }

    @Override
    protected void applyEditableFields(StudentSkill existing, StudentSkill incoming) {
        rejectProtectedChange(incoming.getId(), existing.getId(), "id");
        rejectProtectedChange(incoming.getStudentId(), existing.getStudentId(), "studentId");
        if (incoming.getFileId() != null && !incoming.getFileId().equals(existing.getFileId())) {
            fileReferenceValidator.requireOwned(incoming.getFileId(), "CERTIFICATE");
            existing.setFileId(incoming.getFileId());
        }
        if (incoming.getSkillName() != null) existing.setSkillName(incoming.getSkillName());
        if (incoming.getSkillType() != null) existing.setSkillType(incoming.getSkillType());
        if (incoming.getProficiency() != null) existing.setProficiency(incoming.getProficiency());
        if (incoming.getYears() != null) existing.setYears(incoming.getYears());
    }

    @GetMapping("/by-student")
    public Result<List<StudentSkill>> listByStudent(@RequestParam Long studentId) {
        if (!CurrentUserContext.isAdmin()) {
            studentId = studentProfileResolver.getOrCreateCurrentStudentProfile().getId();
        }
        List<StudentSkill> skills = service.list(new LambdaQueryWrapper<StudentSkill>()
                .eq(StudentSkill::getStudentId, studentId));
        // 批量装文件地址：原来是每条技能查一次 file_resource（N 条 = N 次查询）
        Map<Long, String> fileUrls = fileResourceService.fileUrlsByIds(
                skills.stream().map(StudentSkill::getFileId).toList());
        skills.forEach(skill -> {
            String url = skill.getFileId() == null ? null : fileUrls.get(skill.getFileId());
            if (url != null) {
                skill.setFileUrl(url);
            }
        });
        return Result.success(skills);
    }
}
