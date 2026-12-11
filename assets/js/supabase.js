/**
 * 山东省奶牛遗传改良信息服务平台 - 数据库查询服务
 * 自研业务封装，依赖 supabase 第三方库（软著申请表单独注明）
 */
const DbService = {
  supabaseClient: null,
  config: {
    supabaseUrl: "{{SUPABASE_URL_PLACEHOLDER}}",
    supabaseAnonKey: "{{SUPABASE_ANON_KEY_PLACEHOLDER}}",
    cacheExpireMs: 30 * 1000
  },

  getCacheKey(filterObj) {
    return "cow_query_" + encodeURIComponent(JSON.stringify(filterObj));
  },

  getQueryCache(filterObj) {
    try {
      const key = this.getCacheKey(filterObj);
      const cacheStr = sessionStorage.getItem(key);
      if (!cacheStr) return null;
      const cacheData = JSON.parse(cacheStr);
      if (Date.now() - cacheData.timestamp < this.cacheExpireMs) {
        return cacheData.data;
      }
      sessionStorage.removeItem(key);
    } catch (e) {
      console.warn("读取缓存失败", e);
    }
    return null;
  },

  setQueryCache(filterObj, data) {
    try {
      const key = this.getCacheKey(filterObj);
      sessionStorage.setItem(key, JSON.stringify({
        timestamp: Date.now(),
        data
      }));
    } catch (e) {
      console.warn("写入缓存失败", e);
    }
  },

  initClient() {
    if (this.supabaseClient) return true;
    if (!window.navigator.onLine) return false;
    if (!(window.supabase && window.supabase.createClient)) return false;
    try {
      this.supabaseClient = window.supabase.createClient(
        this.config.supabaseUrl,
        this.config.supabaseAnonKey
      );
      return !!this.supabaseClient;
    } catch (err) {
      console.warn("数据库客户端初始化失败", err);
      return false;
    }
  },

  async queryCowGeneticData(filterParams) {
    const cached = this.getQueryCache(filterParams);
    if (cached) {
      return { success: true, data: cached, msg: "读取缓存" };
    }
    if (!this.initClient()) {
      return { success: false, data: null, msg: "数据库客户端初始化失败" };
    }
    try {
      const { farm, idSearch, startDate, endDate } = filterParams;
      let query = this.supabaseClient
        .from("cow_genetic_eval")
        .select("id,farm,birthday,breed,genomic_ebv,status")
        .order("id", { ascending: true })
        .range(0, 999);

      if (farm && farm !== "all") {
        query = query.eq("farm", farm);
      }
      if (idSearch) {
        const safeId = idSearch.replace(/[\\%_]/g, '\\$&');
        query = query.ilike("id", `%${safeId}%`);
      }
      if (startDate) query = query.gte("birthday", startDate);
      if (endDate) query = query.lte("birthday", endDate);

      const { data, error } = await query;
      if (error) throw error;

      this.setQueryCache(filterParams, data);
      return { success: true, data, msg: "查询成功" };
    } catch (err) {
      console.error("云端查询异常：", err);
      return { success: false, data: null, msg: "云端查询失败" };
    }
  },

  async getCowDetailById(cowId) {
    if (!this.initClient()) return { success: false, data: null };
    try {
      const { data, error } = await this.supabaseClient
        .from("cow_genetic_eval")
        .select("id,farm,birthday,breed,genomic_ebv,raw_pheno_info")
        .eq("id", cowId)
        .maybeSingle();
      if (error) throw error;
      return { success: true, data };
    } catch (err) {
      console.error("详情查询异常", err);
      return { success: false, data: null };
    }
  }
};

// 全局请求序号，用来解决竞态
let latestQueryId = 0;

async function applyFilters() {
  const requestId = ++latestQueryId;
  try {
    // 读取页面筛选值，你原有逻辑保留
    const filterParams = {
      farm: document.getElementById("farmSelect").value,
      idSearch: document.getElementById("idInput").value.trim(),
      startDate: document.getElementById("startDate").value,
      endDate: document.getElementById("endDate").value
    };

    const dbRes = await DbService.queryCowGeneticData(filterParams);
    // 丢弃过期请求
    if (requestId !== latestQueryId) return;

    if (dbRes.success && Array.isArray(dbRes.data)) {
      // 成功，包含空数组：展示暂无数据，不切 mock
      rawData = dbRes.data;
      showToast(dbRes.msg, "success");
    } else {
      // 云端失败，降级本地 mock 数据，并且标记演示
      showToast("云端查询失败，加载演示数据", "warning");
      rawData = getMockData(filterParams);
    }
    currentPage = 1;
    renderTable();
  } catch (e) {
    console.error("筛选主流程异常", e);
    if (requestId !== latestQueryId) return;
    showToast("查询异常，加载演示数据", "error");
    rawData = getMockData(filterParams);
    currentPage = 1;
    renderTable();
  }
}

// mock 本地过滤，补齐日期筛选逻辑
function getMockData(filterParams) {
  const { farm, idSearch, startDate, endDate } = filterParams;
  const mockAll = [
    // 这里放你的演示样例数据
  ];
  return mockAll.filter(item => {
    if (farm !== "all" && item.farm !== farm) return false;
    if (idSearch && !String(item.id).toLowerCase().includes(idSearch.toLowerCase())) return false;
    if (startDate && item.birthday && item.birthday < startDate) return false;
    if (endDate && item.birthday && item.birthday > endDate) return false;
    return true;
  });
}
