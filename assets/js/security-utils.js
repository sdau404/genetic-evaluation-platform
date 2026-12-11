/**
 * 山东省奶牛/种猪遗传改良信息服务平台 - 前端安全公共模块
 * 创建时间：2026年
 * 功能描述：集中处理前端输入校验、防XSS注入、防恶意文件上传及请求令牌生成。
 */

// 1. 防 XSS 跨站脚本攻击（对动态渲染内容进行 HTML 实体转义）
const SecurityUtils = {
    // 转义 HTML 特殊字符
    escapeHTML: function (str) {
        if (!str) return '';
        return String(str).replace(/[&<>'"]/g, function (match) {
            const escapeMap = {
                '&': '&amp;',
                '<': '&lt;',
                '>': '&gt;',
                "'": '&#39;',
                '"': '&quot;'
            };
            return escapeMap[match];
        });
    },

    // 2. 防 SQL 注入（前端预校验，拦截包含恶意指令关键字的输入）
    isValidInput: function (inputStr) {
        // 仅允许字母、数字、下划线、中划线
        const safeRegex = /^[a-zA-Z0-9_-]*$/;
        if (!safeRegex.test(inputStr)) {
            return false;
        }
        // 防止常见的 SQL 注入关键字
        const sqlKeywords = /(select|update|delete|insert|drop|truncate|union|--)/i;
        return !sqlKeywords.test(inputStr);
    },

    // 3. 文件上传安全拦截（白名单与大小限制）
    validateFile: function (fileObject, allowedExts, maxSizeMB) {
        if (!fileObject) return { valid: false, msg: "未选择文件" };

        const fileName = fileObject.name;
        const fileSize = fileObject.size;

        // 获取后缀名
        const ext = fileName.split('.').pop().toLowerCase();
        if (!allowedExts.includes(ext)) {
            return { valid: false, msg: `安全拦截：不支持的文件类型，仅允许 ${allowedExts.join(', ')}` };
        }

        // 检查大小
        if (fileSize > maxSizeMB * 1024 * 1024) {
            return { valid: false, msg: `安全拦截：文件大小超过 ${maxSizeMB}MB 限制` };
        }

        return { valid: true, msg: "校验通过" };
    },

    // 4. 生成 CSRF 请求令牌（利用浏览器加密引擎）
    generateCSRFToken: function () {
        const array = new Uint32Array(4);
        window.crypto.getRandomValues(array);
        return Array.from(array, dec => dec.toString(16).padStart(8, '0')).join('');
    }
};

// 将模块挂载到全局 window 对象，方便各个页面调用
window.SecurityUtils = SecurityUtils;