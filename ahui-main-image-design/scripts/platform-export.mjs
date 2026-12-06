import fs from 'node:fs';
import path from 'node:path';

const amazon = 'https://sellercentral.amazon.com/gp/help/external/G1881?language=en_US';
const aplus = 'https://developer-docs.amazon/sp-api/docs/a-plus-content-examples';
const aplusTypes = 'https://sellercentral.amazon.com/help/hub/reference/external/GLG4RQK2Y2RJADU4';
const tiktok = 'https://partner.tiktokshop.com/docv2/page/edit-global-product-202309';
const douyin = 'https://school.jinritemai.com/doudian/web/articlev0/aHMNDfneBibn';
const douyinListing = 'https://school.jinritemai.com/doudian/web/articlev0/ahean96xqddv';
const now = '2026-12-05';

function size(width, height, max_bytes = null, format = 'JPEG') {
  return { width, height, format, max_bytes };
}
const candidate = (label, dimensions) => ({ label, ...dimensions, status: 'design_default' });
const documented = (label, dimensions, source) => ({ label, ...dimensions, status: 'documented', source, checked_on: now });
const commonDetails = {
  taobao: [750, 1500], tmall: [750, 1500], 'tmall-global': [750, 1500],
  jd: [750, 1200], 'jd-global': [750, 1200], pinduoduo: [750, 1200],
  douyin: [750, 1500], kuaishou: [750, 1200], xiaohongshu: [900, 1350],
  'weixin-shop': [750, 1200], '1688': [790, 1185], 'domestic-generic': [750, 1500],
};

function defaults(m) {
  const market = m.marketplace;
  const isAmazon = market === 'amazon.com';
  const isGlobalTikTok = market === 'tiktok-shop' && m.upload_entry === 'global-product';
  const details = commonDetails[market] || (market === 'tiktok-shop' ? [1600, 1600] :
    market === 'shopify' ? [1200, 900] : market === 'ebay' ? [1200, 900] : [750, 1500]);
  const listing = Array.from({ length: 6 }, (_, index) => {
    const label = index ? '商品副图' : '商品首图';
    if (isAmazon) return documented(label, size(2000, 2000), amazon);
    if (isGlobalTikTok) return documented(label, size(1600, 1600), tiktok);
    if (market === 'douyin' && (!m.upload_entry || m.upload_entry === 'detail-editor'))
      return { ...documented(index === 5 ? '第六张备用主图' : label, size(1200, 1200), douyinListing), ...(index === 5 ? { supplemental: true } : {}) };
    return candidate(label, size(1200, 1200));
  });
  const modern = m.detail_contract === '3.26';
  const aplusType = isAmazon ? (m.aplus_type || (modern ? 'premium' : 'basic')) : null;
  let detail = Array.from({ length: 6 }, (_, i) => {
    const label = '详情图 ' + (i + 1);
    if (market === 'douyin' && (!m.upload_entry || m.upload_entry === 'detail-editor'))
      return documented(label, size(750, 1500), douyin);
    if (isGlobalTikTok) return documented(label, size(1600, 1600), tiktok);
    return candidate(label, size(...details));
  });
  let uploadDetail;
  if (aplusType === 'basic' && modern) {
    const header = documented('Standard Header Image With Text', size(970, 600, 1999999), aplus);
    detail = Array.from({ length: 6 }, (_, i) => ({ ...header, label: '普通 A+ 设计屏 ' + (i + 1), supplemental: true }));
    uploadDetail = Array.from({ length: 5 }, (_, i) => ({ ...header, module: i + 1 }));
  } else if (aplusType === 'basic') {
    // Existing runs retain their original five-module profile.
    detail = [
      { ...documented('Standard Header Image With Text', size(970, 600, 1999999), aplus), module: 1 },
      ...Array.from({ length: 4 }, (_, i) => ({
        ...documented('Standard Single Image & Text', size(300, 300, 1999999), aplus), module: i + 2,
      })),
    ];
  }
  if (aplusType === 'premium') {
    detail = Array.from({ length: 6 }, (_, i) => ({
      ...candidate('Premium Full Image · 桌面图', size(1464, 600, 1999999)), source: aplusTypes, module: i + 1,
    }));
  }
  return { listing, detail, ...(uploadDetail ? { upload_detail: uploadDetail } : {}), aplus_type: aplusType, upload_entry: m.upload_entry || (isAmazon ? 'Seller Central' : market === 'douyin' ? 'detail-editor' : '商品发布默认入口') };
}

const check = (ok, message) => { if (!ok) throw Error(message); };
const nonempty = value => typeof value === 'string' && value.trim();
function validateSlot(slot, membership) {
  check(slot && nonempty(slot.label) && [slot.width, slot.height].every(n => Number.isInteger(n) && n >= 100 && n <= 20000)
    && slot.width * slot.height <= 50000000 && ['JPEG', 'PNG'].includes(slot.format)
    && (slot.max_bytes == null || (Number.isInteger(slot.max_bytes) && slot.max_bytes >= 10000)),
  '无效上传图位或像素规格');
  check(['design_default', 'documented', 'editor_confirmed'].includes(slot.status), '无效的平台规格来源状态');
  if (slot.status !== 'design_default')
    check(nonempty(slot.source) && /^\d{4}-\d{2}-\d{2}$/.test(slot.checked_on), '已核实的规则需要官方或商家后台依据与核对日期');
  if (membership === 'listing') check(slot.module == null, '主图不属于 A+ 模块');
  return slot;
}

export function exportProfile(run, market) {
  const fallback = defaults(market);
  const overridePath = path.join(run, 'platform-overrides.json');
  const override = fs.existsSync(overridePath) ? JSON.parse(fs.readFileSync(overridePath, 'utf8').replace(/^\uFEFF/, '')) : {};
  if (override.marketplace != null) check(override.marketplace === market.marketplace, '平台规则属于另一平台');
  if (override.store_site != null) check(override.store_site === market.store_site, '平台规则属于另一站点');
  const listing = override.listing || fallback.listing;
  const detail = override.detail || fallback.detail;
  check(Array.isArray(listing) && listing.length === 6, '请为六个主图设计位记录成品尺寸；合计超出上传数量时将备用图位明确标为 supplemental');
  check(Array.isArray(detail) && detail.length >= 1 && detail.length <= 14, '详情图位数必须在 1 至 14 之间');
  listing.forEach(slot => validateSlot(slot, 'listing'));
  detail.forEach(slot => validateSlot(slot, 'detail'));
  const uploadDetail = override.detail ? undefined : fallback.upload_detail;
  const modules = uploadDetail || detail;
  if (['basic', 'premium'].includes(fallback.aplus_type)) {
    const limit = fallback.aplus_type === 'basic' ? 5 : 7;
    check(modules.every(slot => Number.isInteger(slot.module) && slot.module >= 1 && slot.module <= limit)
      && modules.every((slot, i) => !i || slot.module >= modules[i - 1].module), 'A+ 图位须按适用模块编号排序');
  }
  const { upload_detail: _, ...profile } = fallback;
  const premiumColumns = fallback.aplus_type === 'premium' && detail.length === 6 &&
    detail.every((slot, i) => slot.width > slot.height && slot.width === detail[0].width &&
      slot.height === detail[0].height && slot.module === i + 1);
  const aplusCanvasRatio = market.detail_contract === '3.26' && (uploadDetail ? '1:1' : premiumColumns ? '3:2' : null);
  return { ...profile, ...(uploadDetail ? { upload_detail: uploadDetail } : {}),
    ...(aplusCanvasRatio ? { aplus_canvas_ratio: aplusCanvasRatio } : {}),
    ...(market.detail_contract === '3.26' && override.detail ? {custom_detail:true} : {}), market: market.marketplace, ...(market.store_site ? { store_site: market.store_site } : {}),
    upload_entry: override.upload_entry || fallback.upload_entry, listing, detail };
}

export function basicModuleGroups(after) {
  const groups = [[1], [2], [3], [4], [5], [6]];
  groups.splice(after - 1, 2, [after, after + 1]);
  return groups;
}

export function dimensions(slot) {
  return slot.width + '×' + slot.height + ' ' + slot.format + (slot.max_bytes ? ' / ≤ ' + slot.max_bytes + ' 字节' : '');
}

export function slotKind(slot) {
  if (slot.supplemental === true) return '补充素材';
  return slot.status === 'design_default' ? '待核平台规格' : '对应上传位';
}
