package com.recruit_resume.controller;

import com.baomidou.mybatisplus.core.metadata.IPage;
import com.baomidou.mybatisplus.extension.plugins.pagination.Page;
import com.baomidou.mybatisplus.extension.service.IService;
import com.recruit_resume.common.BusinessException;
import com.recruit_resume.common.Result;
import com.recruit_resume.common.PageQuery;
import com.recruit_resume.common.ResultCode;
import com.recruit_resume.security.CurrentUser;
import com.recruit_resume.security.CurrentUserContext;
import jakarta.validation.Valid;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;

import java.util.Objects;

/**
 * 泛型 CRUD 基类。
 *
 * <p>这里只做两件事：读/删之前的归属校验（{@link #isOwnedBy}），以及把「更新」限制成
 * 显式的可编辑字段白名单。写操作默认拒绝：子类不覆盖 {@link #prepareCreate} /
 * {@link #applyEditableFields}，就不会意外继承一个能批量赋值整个实体的接口。
 *
 * <p>历史问题：早期版本把整个请求体交给 {@code updateById}，企业可以直接提交
 * {@code status=PUBLISHED} 绕过审核，或者改 {@code companyId} 把岗位转给别家。
 * 「修改前属于我」只能阻止拿别人的记录，阻止不了「修改后转给别人或提升状态」。
 */
public abstract class BaseCrudController<T> {

    protected final IService<T> service;

    protected BaseCrudController(IService<T> service) {
        this.service = service;
    }

    /**
     * 判断这条记录是否属于当前登录用户。
     *
     * <p>子类必须实现，没有默认实现是刻意的——漏实现会编译不过，而不是悄悄放行。
     */
    protected abstract boolean isOwnedBy(T entity, CurrentUser user);

    @GetMapping
    public Result<IPage<T>> page(@Valid PageQuery query) {
        return Result.success(service.page(Page.of(query.getCurrent(), query.getSize())));
    }

    @GetMapping("/{id}")
    public Result<T> get(@PathVariable Long id) {
        return Result.success(requireOwned(id));
    }

    /**
     * 通用创建。默认拒绝，子类必须实现 {@link #prepareCreate} 并显式放开。
     */
    @PostMapping
    public Result<T> create(@Valid @RequestBody T body) {
        T prepared = prepareCreate(body);
        service.save(prepared);
        return Result.success(prepared);
    }

    /**
     * 通用更新。只把 {@link #applyEditableFields} 白名单内的字段写回，
     * 归属、审核状态、计数、审计时间等字段永远不会从请求体进入数据库。
     */
    @PutMapping("/{id}")
    public Result<T> update(@PathVariable Long id, @Valid @RequestBody T body) {
        T existing = requireOwned(id);
        applyEditableFields(existing, body);
        service.updateById(existing);
        return Result.success(existing);
    }

    @DeleteMapping("/{id}")
    public Result<Void> delete(@PathVariable Long id) {
        requireOwned(id);
        service.removeById(id);
        return Result.success();
    }

    /**
     * 准备创建的实体：子类在这里设置归属字段、清除客户端传入的主键。
     * 默认抛 403，避免「忘了覆盖」变成可批量赋值的创建接口。
     */
    protected T prepareCreate(T body) {
        throw new BusinessException(ResultCode.FORBIDDEN.getCode(), "该资源不支持通用创建接口");
    }

    /**
     * 把请求体中的可编辑字段复制到数据库里的现有记录。
     * 默认抛 403，避免「忘了覆盖」变成可批量赋值的更新接口。
     */
    protected void applyEditableFields(T existing, T incoming) {
        throw new BusinessException(ResultCode.FORBIDDEN.getCode(), "该资源不支持通用更新接口");
    }

    /**
     * 请求体带了受保护字段且值发生变化时拒绝；值相同（前端原样回传）则忽略。
     */
    protected final void rejectProtectedChange(Object incoming, Object current, String field) {
        if (incoming != null && !Objects.equals(incoming, current)) {
            throw new BusinessException(ResultCode.FORBIDDEN.getCode(), "不允许修改字段: " + field);
        }
    }

    /**
     * 按 id 取记录并校验归属；不存在抛 404，不属于当前用户抛 403。
     *
     * <p>管理员放行：审核场景需要读任意记录。注意 /api/student/ 与 /api/company/ 前缀
     * 在拦截器里就已经把管理员挡住了，所以这个例外只影响 /api/jobs/ 这类公共前缀的读接口。
     */
    protected T requireOwned(Long id) {
        T entity = service.getById(id);
        if (entity == null) {
            throw new BusinessException(ResultCode.NOT_FOUND);
        }
        CurrentUser user = CurrentUserContext.require();
        if ("ADMIN".equals(user.getRole())) {
            return entity;
        }
        if (!isOwnedBy(entity, user)) {
            throw new BusinessException(ResultCode.FORBIDDEN);
        }
        return entity;
    }
}
