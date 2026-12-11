/**
 * 山东省奶牛遗传改良信息服务平台 - 统一登录认证模块
 *
 * 用法：在业务页的内联 script 之前引入 <script src="auth.js"></script>，
 * 然后调用 DairyAuth.init({ ... })。
 *
 * 认证方式：
 *   1) 未填写 Supabase 配置时 -> 演示模式（本地演示账号，仅限自测，不具备真实鉴权能力）
 *   2) 填写真实 Supabase URL / AnonKey 后 -> 自动切换 Supabase Auth
 *
 * 依赖：@supabase/supabase-js（仅在真实模式下动态从 CDN 加载；软著申请表需单独注明）
 */
(function (global) {
    'use strict';

    if (global.__dairyAuthLoaded) return;
    global.__dairyAuthLoaded = true;

    // ===================== 配置（填真实值即自动启用 Supabase Auth） =====================
    var CONFIG = {
        supabaseUrl: 'YOUR_SUPABASE_URL',
        supabaseAnonKey: 'YOUR_SUPABASE_ANON_KEY',
        supabaseCdn: 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/dist/umd/supabase.js',
        sessionKey: 'dairy_auth_session',
        legacyKey: 'username'
    };

    // 演示账号：仅用于本地 UI 自测，禁止用于生产；真实模式下不参与鉴权
    var DEMO_ACCOUNTS = [
        { email: '992844278@qq.com', password: '404sdausdau', label: '演示账号（仅供本地自测）' }
    ];

    var DEFAULT_DOM = {
        headerActions: 'auth-header-actions',
        mobileSlot: 'auth-mobile-slot',
        userContainer: 'user-info',
        usernameDisplay: 'username-display',
        loginBtn: 'login-button-header',
        logoutBtn: 'logout-button',
        mobileUser: 'mobile-user-info',
        mobileUsernameDisplay: 'mobile-username-display',
        mobileLoginBtn: 'mobile-login-button',
        mobileLogoutBtn: 'mobile-logout-button',
        gate: 'not-logged-in',
        content: 'main-content',
        loginModal: 'login-modal',
        loginForm: 'login-form',
        usernameInput: 'username',
        passwordInput: 'password',
        remember: 'remember-me',
        alert: 'login-alert',
        modalClose: 'close-login-modal',
        mainLoginBtn: 'login-button-main',
        demoBadge: 'da-demo-badge'
    };

    var state = {
        inited: false,
        initPromise: null,
        options: null,
        dom: null,
        mode: 'demo',
        session: null,
        listeners: [],
        client: null,
        supabaseReady: null,
        overflowCount: 0,
        overflowSaved: ''
    };

    // ===================== 工具函数 =====================
    function byId(id) { return id ? document.getElementById(id) : null; }

    function setDisplay(el, val) {
        if (el && el.style) el.style.display = val;
    }

    function looksUnfilled(v) {
        v = String(v || '').trim();
        return !v ||
            /^(YOUR_|__|PLACEHOLDER|<.*>|\{\{.*\}\})/i.test(v) ||
            !/^https:\/\//i.test(v) ||
            v.length < 20;
    }

    function isConfigured() {
        return !looksUnfilled(CONFIG.supabaseUrl) && !looksUnfilled(CONFIG.supabaseAnonKey);
    }

    function toAppSession(session) {
        if (!session || !session.user) return null;
        return {
            mode: 'supabase',
            email: session.user.email || '',
            user_id: session.user.id || ''
        };
    }

    function readAppSession() {
        try {
            var raw = localStorage.getItem(CONFIG.sessionKey);
            if (!raw) return null;
            var obj = JSON.parse(raw);
            return obj && obj.email ? obj : null;
        } catch (e) {
            console.warn('[DairyAuth] 读取会话失败', e);
            return null;
        }
    }

    function writeAppSession(session) {
        try {
            if (session) localStorage.setItem(CONFIG.sessionKey, JSON.stringify(session));
            else localStorage.removeItem(CONFIG.sessionKey);
        } catch (e) {
            console.warn('[DairyAuth] 写入会话失败', e);
        }
    }

    function migrateLegacy() {
        try {
            var legacy = localStorage.getItem(CONFIG.legacyKey);
            if (!legacy || readAppSession()) return;
            writeAppSession({ mode: state.mode, email: legacy, user_id: '' });
            localStorage.removeItem(CONFIG.legacyKey);
        } catch (e) {
            console.warn('[DairyAuth] 旧会话迁移失败', e);
        }
    }

    // body.overflow 引用计数，避免与页面已有 modal 互相清空
    function lockScroll() {
        if (state.overflowCount === 0) state.overflowSaved = document.body.style.overflow || '';
        state.overflowCount++;
        document.body.style.overflow = 'hidden';
    }

    function unlockScroll() {
        if (state.overflowCount === 0) return;
        state.overflowCount--;
        if (state.overflowCount === 0) document.body.style.overflow = state.overflowSaved;
    }

    // ===================== Supabase（真实模式） =====================
    function loadSupabase() {
        if (global.supabase && global.supabase.createClient) return Promise.resolve(global.supabase);
        if (state.supabaseReady) return state.supabaseReady;
        state.supabaseReady = new Promise(function (resolve, reject) {
            var s = document.createElement('script');
            s.src = CONFIG.supabaseCdn;
            s.onload = function () {
                if (global.supabase && global.supabase.createClient) resolve(global.supabase);
                else reject(new Error('supabase-js 加载后未找到 createClient'));
            };
            s.onerror = function () { reject(new Error('Supabase CDN 加载失败')); };
            document.head.appendChild(s);
        });
        return state.supabaseReady;
    }

    function ensureClient() {
        if (state.client) return Promise.resolve(state.client);
        return loadSupabase().then(function (supabase) {
            state.client = supabase.createClient(CONFIG.supabaseUrl, CONFIG.supabaseAnonKey, {
                auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false }
            });
            return state.client;
        });
    }

    // ===================== 样式注入 =====================
    var AUTH_CSS = [
        '.header-actions{display:flex;align-items:center;gap:10px}',
        '.btn-login-header,.btn-logout{cursor:pointer;padding:6px 12px;border:1px solid #d0d7de;border-radius:6px;background:#fff;color:#1f6feb;font-size:14px}',
        '.btn-logout{color:#c0392b}',
        '.user-greeting{font-size:14px;color:#333;margin-right:8px}',
        '.login-card{max-width:440px;margin:48px auto;padding:28px;background:#fff;border:1px solid #e1e4e8;border-radius:10px;text-align:center;box-shadow:0 4px 18px rgba(0,0,0,.08)}',
        '.login-card h3{margin:0 0 10px;font-size:20px}',
        '.login-card p{color:#666;font-size:14px;margin:8px 0 20px}',
        '.login-card button{cursor:pointer}',
        '.da-login-overlay{position:fixed;inset:0;background:rgba(0,0,0,.5);display:none;align-items:center;justify-content:center;z-index:10000}',
        '.da-login-overlay.show{display:flex}',
        '.da-login-dialog{background:#fff;border-radius:10px;padding:28px;width:360px;max-width:92vw;box-shadow:0 12px 40px rgba(0,0,0,.25)}',
        '.da-login-dialog h3{margin:0 0 16px;font-size:18px}',
        '.da-login-dialog label{display:block;margin:12px 0;font-size:14px;color:#333;text-align:left}',
        '.da-login-dialog input[type=text],.da-login-dialog input[type=email],.da-login-dialog input[type=password]{width:100%;box-sizing:border-box;padding:9px 10px;margin-top:6px;border:1px solid #d0d7de;border-radius:6px;font-size:14px}',
        '.da-login-dialog .alert{padding:8px 10px;border-radius:6px;font-size:13px;margin:10px 0;display:none}',
        '.da-login-dialog .alert-success{background:#e6ffed;color:#1a7f37}',
        '.da-login-dialog .alert-danger{background:#ffebe9;color:#cf222e}',
        '.da-login-dialog .da-auth-submit{cursor:pointer;padding:9px 18px;border:0;border-radius:6px;background:#1f6feb;color:#fff;font-size:14px}',
        '.da-login-dialog .da-login-close{cursor:pointer;padding:9px 16px;border:1px solid #d0d7de;border-radius:6px;background:#fff;color:#555;font-size:14px;margin-left:8px}',
        '.da-demo-badge{display:inline-block;background:#fff4e5;color:#9a6700;font-size:12px;padding:2px 8px;border-radius:10px;margin-bottom:10px}',
        '.da-auth-mobile-slot{list-style:none}'
    ].join('\n');

    function injectCSS() {
        if (byId('dairy-auth-style')) return;
        // shangchuan.txt 已有完整登录样式（.login-card），避免覆盖
        var existing = Array.prototype.map.call(document.querySelectorAll('style'), function (s) {
            return s.textContent || '';
        }).join('\n');
        if (existing.indexOf('.login-card') !== -1) return;
        var style = document.createElement('style');
        style.id = 'dairy-auth-style';
        style.textContent = AUTH_CSS;
        document.head.appendChild(style);
    }

    // ===================== DOM 补齐 =====================
    function ensureElement(id, tag, parent, className, html) {
        var node = byId(id);
        if (node) return node;
        node = document.createElement(tag);
        node.id = id;
        if (className) node.className = className;
        if (html) node.innerHTML = html;
        (parent || document.body).appendChild(node);
        return node;
    }

    function ensureDom() {
        var d = state.dom;

        // 1) 顶部用户条
        var header = document.querySelector('header') || document.body;
        var actions = ensureElement(d.headerActions, 'div', header, 'header-actions');
        if (!byId(d.userContainer)) {
            var user = document.createElement('div');
            user.id = d.userContainer;
            user.style.display = 'none';
            user.style.alignItems = 'center';
            user.style.gap = '10px';
            user.innerHTML = '<span class="user-greeting">欢迎，<span id="' + d.usernameDisplay + '"></span></span>' +
                '<button id="' + d.logoutBtn + '" class="btn-logout"><i class="fa-solid fa-sign-out"></i> 退出</button>';
            actions.appendChild(user);
        }
        if (!byId(d.loginBtn)) {
            var loginBtn = document.createElement('button');
            loginBtn.id = d.loginBtn;
            loginBtn.className = 'btn-login-header';
            loginBtn.innerHTML = '<i class="fa-solid fa-sign-in"></i> 登录';
            actions.appendChild(loginBtn);
        }

        // 2) 移动端菜单 slot
        var slot = byId(d.mobileSlot);
        if (slot) {
            if (!byId(d.mobileUser)) {
                var mu = document.createElement('li');
                mu.id = d.mobileUser;
                mu.style.display = 'none';
                mu.innerHTML = '<span>欢迎，<span id="' + d.mobileUsernameDisplay + '"></span></span>' +
                    ' <button id="' + d.mobileLogoutBtn + '" class="btn-logout">退出</button>';
                slot.appendChild(mu);
            }
            if (!byId(d.mobileLoginBtn)) {
                var ml = document.createElement('li');
                ml.id = d.mobileLoginBtn;
                ml.innerHTML = '<button class="btn-login-header">登录</button>';
                slot.appendChild(ml);
            }
        }

        // 3) 未登录提示（缺失时插到业务容器之前）
        if (!byId(d.gate)) {
            var content = byId(d.content);
            var gate = document.createElement('div');
            gate.id = d.gate;
            gate.className = 'login-card';
            gate.innerHTML = '<h3>请先登录</h3><p>该功能需要登录后才能使用，请使用您的账号登录系统。</p>' +
                '<button type="button" data-auth-open-login class="btn btn-primary">立即登录</button>';
            if (content && content.parentNode) content.parentNode.insertBefore(gate, content);
            else document.body.appendChild(gate);
        }

        // 4) 业务内容容器（缺失则无法自动隐藏，给出提示）
        if (!byId(d.content)) {
            console.warn('[DairyAuth] 未找到业务内容容器 #' + d.content + '，无法自动隐藏业务内容');
        }

        // 5) 登录弹窗
        if (!byId(d.loginModal)) {
            var modal = document.createElement('div');
            modal.id = d.loginModal;
            modal.className = 'modal-overlay da-login-overlay';
            modal.innerHTML =
                '<div class="da-login-dialog">' +
                    '<h3>账号登录</h3>' +
                    '<div id="' + d.demoBadge + '" class="da-demo-badge"></div>' +
                    '<form id="' + d.loginForm + '">' +
                        '<label>邮箱<input id="' + d.usernameInput + '" type="email" autocomplete="username" required></label>' +
                        '<label>密码<input id="' + d.passwordInput + '" type="password" autocomplete="current-password" required></label>' +
                        '<label style="font-size:13px"><input id="' + d.remember + '" type="checkbox" style="width:auto;margin:0 6px 0 0;vertical-align:middle">记住我</label>' +
                        '<div id="' + d.alert + '" class="alert" role="alert"></div>' +
                        '<button type="submit" class="da-auth-submit">登录</button>' +
                        '<button type="button" id="' + d.modalClose + '" class="da-login-close">关闭</button>' +
                    '</form>' +
                '</div>';
            document.body.appendChild(modal);
        }

        // 6) 演示模式徽标
        var badge = byId(d.demoBadge);
        if (badge) {
            var badgeText = state.mode === 'demo' ? '演示模式（仅供本地自测）' : '';
            badge.textContent = badgeText;
            badge.style.display = badgeText ? 'inline-block' : 'none';
        }
    }

    // ===================== UI 渲染 =====================
    function renderUI(session) {
        if (state.options && state.options.autoRender === false) return;
        var d = state.dom;
        var loggedIn = !!session;
        var email = loggedIn ? (session.email || '') : '';

        setDisplay(byId(d.gate), loggedIn ? 'none' : 'block');
        setDisplay(byId(d.content), loggedIn ? 'block' : 'none');
        setDisplay(byId(d.userContainer), loggedIn ? 'flex' : 'none');
        setDisplay(byId(d.loginBtn), loggedIn ? 'none' : 'inline-flex');
        setDisplay(byId(d.logoutBtn), loggedIn ? 'inline-flex' : 'none');
        setDisplay(byId(d.mobileUser), loggedIn ? 'block' : 'none');
        setDisplay(byId(d.mobileLoginBtn), loggedIn ? 'none' : 'block');
        setDisplay(byId(d.mobileLogoutBtn), loggedIn ? 'block' : 'none');

        var u1 = byId(d.usernameDisplay); if (u1) u1.textContent = email;
        var u2 = byId(d.mobileUsernameDisplay); if (u2) u2.textContent = email;

        if (!loggedIn) closeLogin();
    }

    function notify(session) {
        state.session = session;
        writeAppSession(session);
        renderUI(session);
        state.listeners.slice().forEach(function (cb) {
            try { cb(session); } catch (e) { console.error('[DairyAuth] 监听回调异常', e); }
        });
        if (session && state.options && typeof state.options.onShow === 'function') {
            try { state.options.onShow(session); } catch (e) { console.error('[DairyAuth] onShow 异常', e); }
        }
        if (!session && state.options && typeof state.options.onHide === 'function') {
            try { state.options.onHide(); } catch (e) { console.error('[DairyAuth] onHide 异常', e); }
        }
    }

    // ===================== 弹窗 =====================
    function openLogin() {
        var modal = byId(state.dom.loginModal);
        if (!modal) return;
        modal.classList.add('show');
        lockScroll();
    }

    function closeLogin() {
        var modal = byId(state.dom.loginModal);
        if (!modal || !modal.classList.contains('show')) return;
        modal.classList.remove('show');
        unlockScroll();
    }

    function showAlert(msg, ok) {
        var alert = byId(state.dom.alert);
        if (!alert) return;
        alert.className = 'alert ' + (ok ? 'alert-success' : 'alert-danger');
        alert.textContent = msg;
        alert.style.display = 'block';
    }

    function clearAlert() {
        var alert = byId(state.dom.alert);
        if (!alert) return;
        alert.textContent = '';
        alert.style.display = 'none';
    }

    // ===================== 登录 / 退出 =====================
    function signIn(params) {
        var email = String((params && params.email) || '').trim();
        var password = String((params && params.password) || '');

        if (state.mode === 'demo') {
            var accounts = (state.options && state.options.demoAccounts) || DEMO_ACCOUNTS;
            var hit = accounts.find(function (a) {
                return a.email.toLowerCase() === email.toLowerCase() && a.password === password;
            });
            if (!hit) return Promise.resolve({ user: null, error: '邮箱或密码错误' });
            var session = { mode: 'demo', email: hit.email, user_id: '' };
            notify(session);
            return Promise.resolve({ user: session, error: null });
        }

        return ensureClient().then(function (client) {
            return client.auth.signInWithPassword({ email: email, password: password });
        }).then(function (res) {
            if (res.error) return { user: null, error: res.error.message || '邮箱或密码错误' };
            var session = toAppSession(res.data.session);
            notify(session);
            return { user: session, error: null };
        }).catch(function (err) {
            console.error('[DairyAuth] 登录异常', err);
            return { user: null, error: '登录失败，请稍后再试' };
        });
    }

    function signOut() {
        var done = state.mode === 'supabase' && state.client
            ? state.client.auth.signOut().catch(function (e) { console.warn('[DairyAuth] 退出异常', e); })
            : Promise.resolve();
        return done.then(function () {
            notify(null);
        });
    }

    function getSession() {
        if (state.mode === 'supabase' && state.client) {
            return state.client.auth.getSession().then(function (res) {
                return toAppSession(res.data && res.data.session);
            }).catch(function () { return null; });
        }
        return Promise.resolve(readAppSession());
    }

    // ===================== 事件绑定 =====================
    function bindEvents() {
        var d = state.dom;
        var bound = state.options && state.options._boundFlag;
        if (bound && bound.done) return;
        if (bound) bound.done = true;

        // 所有 data-auth-open-login 元素
        document.querySelectorAll('[data-auth-open-login]').forEach(function (el) {
            el.addEventListener('click', function (e) { e.preventDefault(); openLogin(); });
        });

        [d.loginBtn, d.mobileLoginBtn, d.mainLoginBtn].forEach(function (id) {
            var el = byId(id);
            if (el && !el.__authBound) {
                el.addEventListener('click', function (e) { e.preventDefault(); openLogin(); });
                el.__authBound = true;
            }
        });

        [d.logoutBtn, d.mobileLogoutBtn].forEach(function (id) {
            var el = byId(id);
            if (el && !el.__authBound) {
                el.addEventListener('click', function (e) {
                    e.preventDefault();
                    signOut();
                });
                el.__authBound = true;
            }
        });

        var closeBtn = byId(d.modalClose);
        if (closeBtn && !closeBtn.__authBound) {
            closeBtn.addEventListener('click', closeLogin);
            closeBtn.__authBound = true;
        }

        var modal = byId(d.loginModal);
        if (modal && !modal.__authBound) {
            modal.addEventListener('click', function (e) { if (e.target === modal) closeLogin(); });
            modal.__authBound = true;
        }

        document.addEventListener('keydown', function (e) {
            if (e.key === 'Escape') closeLogin();
        });

        var form = byId(d.loginForm);
        if (form && !form.__authBound) {
            form.addEventListener('submit', function (e) {
                e.preventDefault();
                clearAlert();
                signIn({
                    email: (byId(d.usernameInput) || {}).value,
                    password: (byId(d.passwordInput) || {}).value
                }).then(function (res) {
                    if (res.error) { showAlert(res.error, false); return; }
                    showAlert('登录成功！', true);
                    setTimeout(function () {
                        closeLogin();
                        if (form && form.reset) form.reset();
                    }, 400);
                });
            });
            form.__authBound = true;
        }
    }

    // ===================== init =====================
    function init(options) {
        if (state.inited) return state.initPromise || Promise.resolve();
        state.inited = true;

        options = options || {};
        options.dom = options.dom || {};
        options._boundFlag = { done: false };
        state.options = options;
        state.dom = Object.assign({}, DEFAULT_DOM, options.dom);

        // 把 init 时传入的 onAuthChange 注册为监听器（notify 才会触发它）
        if (typeof options.onAuthChange === 'function') {
            state.listeners.push(options.onAuthChange);
        }

        state.initPromise = (function () {
            state.mode = isConfigured() ? 'supabase' : 'demo';

            injectCSS();
            ensureDom();
            migrateLegacy();
            bindEvents();

            if (state.mode === 'demo') {
                var stored = readAppSession();
                notify(stored);
                return Promise.resolve(stored);
            }

            return ensureClient().then(function (client) {
                return client.auth.getSession().then(function (res) {
                    var session = toAppSession(res.data && res.data.session);
                    var stored = readAppSession();
                    if (!session && stored && stored.mode === 'demo') writeAppSession(null);
                    notify(session);
                    return session;
                });
            }).then(function (session) {
                state.client.auth.onAuthStateChange(function (event, authSession) {
                    if (event === 'INITIAL_SESSION') return;
                    var next = toAppSession(authSession);
                    state.session = next;
                    if (event === 'TOKEN_REFRESHED') return;
                    writeAppSession(next);
                    renderUI(next);
                    state.listeners.slice().forEach(function (cb) {
                        try { cb(next); } catch (e) { console.error('[DairyAuth] 监听回调异常', e); }
                    });
                    if (next && typeof state.options.onShow === 'function') state.options.onShow(next);
                    if (!next && typeof state.options.onHide === 'function') state.options.onHide();
                });
                return session;
            }).catch(function (err) {
                console.error('[DairyAuth] Supabase 初始化失败，降级为演示模式', err);
                state.mode = 'demo';
                var badge = byId(state.dom.demoBadge);
                if (badge) badge.textContent = '演示模式（Supabase 不可用，仅供本地自测）';
                var stored = readAppSession();
                notify(stored);
                return stored;
            });
        })();

        return state.initPromise;
    }

    // ===================== 对外 API =====================
    global.DairyAuth = {
        init: init,
        getSession: getSession,
        signIn: signIn,
        signOut: signOut,
        onAuthChange: function (cb) {
            if (typeof cb !== 'function') return function () {};
            state.listeners.push(cb);
            return function () {
                var i = state.listeners.indexOf(cb);
                if (i !== -1) state.listeners.splice(i, 1);
            };
        },
        isAuthenticated: function () { return !!state.session; },
        requireAuth: function () {
            if (state.session) return true;
            openLogin();
            return false;
        },
        isDemo: function () { return state.mode === 'demo'; },
        getClient: function () { return state.mode === 'supabase' ? state.client : null; },
        openLogin: openLogin,
        closeLogin: closeLogin,
        config: CONFIG
    };

})(window);
