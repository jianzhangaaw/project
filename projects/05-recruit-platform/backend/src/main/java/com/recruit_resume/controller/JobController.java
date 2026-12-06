package com.recruit_resume.controller;

import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import com.baomidou.mybatisplus.core.metadata.IPage;
import com.baomidou.mybatisplus.extension.plugins.pagination.Page;
import com.recruit_resume.common.Result;
import com.recruit_resume.common.PageQuery;
import com.recruit_resume.entity.Company;
import com.recruit_resume.entity.Job;
import com.recruit_resume.security.CurrentUser;
import com.recruit_resume.security.CurrentUserContext;
import com.recruit_resume.service.CompanyService;
import com.recruit_resume.service.JobService;
import org.springframework.util.StringUtils;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.util.List;
import java.util.Map;
import java.util.function.Function;
import java.util.stream.Collectors;

@RestController
@RequestMapping("/api/jobs")
public class JobController extends BaseCrudController<Job> {

    private final JobService service;
    private final CompanyService companyService;

    public JobController(JobService service, CompanyService companyService) {
        super(service);
        this.service = service;
        this.companyService = companyService;
    }

    @Override
    protected boolean isOwnedBy(Job entity, CurrentUser user) {
        if (entity.getCompanyId() == null) {
            return false;
        }
        Company company = companyService.getById(entity.getCompanyId());
        return company != null && user.getUserId().equals(company.getUserId());
    }

    /**
     * 通用 PUT 只允许改岗位内容字段；归属、状态、审核原因、浏览量都由服务端控制。
     * 请求体带了这些字段且值发生变化时直接 403，原样回传（值未变）则忽略。
     */
    @Override
    protected void applyEditableFields(Job existing, Job incoming) {
        rejectProtectedChange(incoming.getId(), existing.getId(), "id");
        rejectProtectedChange(incoming.getCompanyId(), existing.getCompanyId(), "companyId");
        rejectProtectedChange(incoming.getStatus(), existing.getStatus(), "status");
        rejectProtectedChange(incoming.getReviewReason(), existing.getReviewReason(), "reviewReason");
        rejectProtectedChange(incoming.getViewCount(), existing.getViewCount(), "viewCount");

        if (incoming.getJobName() != null) existing.setJobName(incoming.getJobName());
        if (incoming.getJobType() != null) existing.setJobType(incoming.getJobType());
        if (incoming.getCity() != null) existing.setCity(incoming.getCity());
        if (incoming.getSalaryRange() != null) existing.setSalaryRange(incoming.getSalaryRange());
        if (incoming.getEducationRequirement() != null) {
            existing.setEducationRequirement(incoming.getEducationRequirement());
        }
        if (incoming.getMajorRequirement() != null) {
            existing.setMajorRequirement(incoming.getMajorRequirement());
        }
        if (incoming.getSkillRequirement() != null) {
            existing.setSkillRequirement(incoming.getSkillRequirement());
        }
        if (incoming.getDescription() != null) existing.setDescription(incoming.getDescription());
    }

    /**
     * 建岗位。原来走的是 BaseCrud 的 create，companyId 由请求体决定，
     * 企业能给别家发岗位；status 也能自己填成 PUBLISHED 绕过审核。
     * 这里强制用当前企业、强制草稿态。
     */
    @Override
    @org.springframework.web.bind.annotation.PostMapping
    public Result<Job> create(@org.springframework.web.bind.annotation.RequestBody Job body) {
        Company company = companyService.getOne(new LambdaQueryWrapper<Company>()
                .eq(Company::getUserId, CurrentUserContext.userId())
                .last("limit 1"));
        if (company == null) {
            throw new com.recruit_resume.common.BusinessException("请先完善企业信息");
        }
        body.setId(null);
        body.setCompanyId(company.getId());
        body.setStatus("DRAFT");
        body.setReviewReason(null);
        body.setViewCount(0);
        service.save(body);
        return Result.success(body);
    }

    @GetMapping("/published")
    public Result<IPage<Job>> published(
            PageQuery query,
            @RequestParam(required = false) String keyword,
            @RequestParam(required = false) String city,
            @RequestParam(required = false) String jobType
    ) {
        LambdaQueryWrapper<Job> wrapper = new LambdaQueryWrapper<Job>()
                .eq(Job::getStatus, "PUBLISHED")
                .like(StringUtils.hasText(keyword), Job::getJobName, keyword)
                .eq(StringUtils.hasText(city), Job::getCity, city)
                .eq(StringUtils.hasText(jobType), Job::getJobType, jobType)
                .orderByDesc(Job::getCreatedAt);
        IPage<Job> page = service.page(Page.of(query.getCurrent(), query.getSize()), wrapper);
        fillCompanyInfo(page.getRecords());
        return Result.success(page);
    }

    @GetMapping("/by-company")
    public Result<List<Job>> listByCompany(@RequestParam Long companyId) {
        return Result.success(service.list(new LambdaQueryWrapper<Job>()
                .eq(Job::getCompanyId, companyId)
                .orderByDesc(Job::getUpdatedAt)));
    }

    private void fillCompanyInfo(List<Job> jobs) {
        List<Long> companyIds = jobs.stream()
                .map(Job::getCompanyId)
                .filter(id -> id != null)
                .distinct()
                .toList();
        if (companyIds.isEmpty()) {
            return;
        }
        Map<Long, Company> companyById = companyService.listByIds(companyIds).stream()
                .collect(Collectors.toMap(Company::getId, Function.identity()));

        for (Job job : jobs) {
            Company company = companyById.get(job.getCompanyId());
            if (company == null) {
                continue;
            }
            job.setCompanyName(company.getCompanyName());
            job.setIndustry(company.getIndustry());
            job.setCompanySize(company.getCompanySize());
        }
    }

    @PatchMapping("/{id}/status")
    public Result<Void> updateStatus(@PathVariable Long id, @RequestParam String status) {
        Job existing = requireOwned(id);
        if (!"DRAFT".equals(status) && !"PENDING".equals(status) && !"OFFLINE".equals(status)) {
            throw new com.recruit_resume.common.BusinessException("企业只能把岗位置为 DRAFT、PENDING 或 OFFLINE");
        }
        if ("PUBLISHED".equals(existing.getStatus()) && "PENDING".equals(status)) {
            throw new com.recruit_resume.common.BusinessException("已发布岗位不能重新提交审核");
        }
        // 只允许 DRAFT/PENDING/OFFLINE，重新提交时要把上一次的驳回原因清掉。
        // updateById 会跳过 null 字段，所以用 UpdateWrapper 显式 set(null)。
        service.update(new com.baomidou.mybatisplus.core.conditions.update.LambdaUpdateWrapper<Job>()
                .eq(Job::getId, id)
                .set(Job::getStatus, status)
                .set(Job::getReviewReason, null));
        return Result.success();
    }
}
