# 商品图库与详情图的上架规格

在文案策划前读取 platform-plan。上传位尺寸与生图板比例分开规划。国内商品详情默认六屏竖向连续阅读，Amazon 默认六屏横向高级 A+。设计屏与后台模块按实际用途记录。母版比例自动按目标图位与行列匹配，参考[整套流程的比例表](listing-and-detail.md#详情母版比例与裁切)。详情高清逐格适配实际上传像素。另按实际模块登记桌面图和移动图。规格以市场站点、商品类目、编辑入口和上传图位为单位。遇到规则变化或新入口时，优先使用当前商家编辑器提示和官方文档。查到可靠证据即可更新本次规则，不需要让用户挑尺寸。店铺或类目差异明显且未能读取时，只问会改变成品的问题。草稿测试和正式发布需要用户另行安排。

| 平台 | 自动选择 | 依据和边界 |
|---|---|---|
| 抖音电商 | 普通商详装修六张 750×1500 JPEG。普通主图采用 1200×1200，保留第六张为备用素材。若明确用 3:4 或额外素材位，先按实际入口和类目规划 | 商详装修建议 620–1290 宽、高度小于 2000，支持 JPG/JPEG/PNG。主图规范有基础像素和数量指引。类目要求优先。[商详装修指南](https://school.jinritemai.com/doudian/web/articlev0/aHMNDfneBibn) · [主图发布规范](https://school.jinritemai.com/doudian/web/articlev0/ahean96xqddv) |
| 淘宝、天猫、天猫国际 | 默认手机商品详情，候选 750×1500。明确 PC 时按相应内容栏、编辑器或接口匹配 | 具体接口有独立尺寸限制。不要把一个 API 的尺寸写成整个手机后台的规则。[淘宝开放平台](https://developer.alibaba.com/docs/api.htm?apiId=140) |
| 京东、京东国际 | 默认移动商品详情，候选 750×1200。独立区分移动商详和 PC 装修位 | 查京麦对应发布入口的宽度、高度和体积。[京东商品详情文档](https://opendoc.jd.com/iopv2/iopv2/%E5%95%86%E5%93%81/%E6%9F%A5%E8%AF%A2%E5%95%86%E5%93%81%E8%AF%A6%E6%83%85.html) |
| 拼多多、快手、微信小店 | 各自按商品详情入口读规则，设计候选 750×1200。轮播、白底与商品详情分别识别 | 对应入口待核实完整像素、格式、字节和数量。[快手商品编辑](https://open.kwaixiaodian.com/zone/new/docs/api?name=open.item.edit&version=1) |
| 小红书电商 | 千帆商品详情候选 900×1350。可按真实店铺发布入口调整 | 商品、商品详情和笔记是不同上传位置。类目另有内容要求。[小红书商品发布规范](https://school.xiaohongshu.com/rule/detail/17/3230) |
| 1688 | 默认商品详细说明，候选 790×1185。按移动和 PC 编辑视图核实 | 尚未确认可作为硬约束的统一像素。 |
| Amazon US 商品图库 | 默认 2000×2000 JPEG，白底主图按 Amazon 类目和实物要求 | 商品图库最长边 500–10000，JPEG 是推荐格式。按现行要求处理实拍首图、AI 人像标注和类目规则。[商品图片要求](https://sellercentral.amazon.com/gp/help/external/G1881?language=en_US) |
| Amazon US Basic A+ | 用户明确选普通时使用。1:1 小样切出六张横向设计屏，高清为六张 970×600 设计图及五张 970×600 标准标题图模块稿，两屏共用一个模块。文案默认直接上图 | 普通 A+ 最多五个模块。970×600 是标准标题图最小像素。可按用户指定的实际模块调整，例如 970×300 文字叠加模块。图片文件小于 2 MB。[官方模块例子](https://developer-docs.amazon/sp-api/docs/a-plus-content-examples) · [A+ 图文指南](https://sellercentral.amazon.com/help/hub/reference/external/GGW8U76SSNTRTBX7) |
| Amazon US Premium A+ | 默认设计分支，3:2 小样切为六张横图，高清桌面全宽候选 1464×600。文案默认直接上图。有独立移动图位时按选定模块另定构图 | 高级 A+ 最多七个模块。桌面与移动的尺寸、必填字段和资格按实际入口核准，默认候选标为待核。[官方类型对照](https://sellercentral.amazon.com/help/hub/reference/external/GLG4RQK2Y2RJADU4) · [A+ 设计指南](https://sell.amazon.com/blog/a-plus-content-design-guide) |
| TikTok Shop 全球商品编辑 | 用户确实用这一路径或有对应绑定时，商品图库与详情分别出 1600×1600，并给正文。当地 Seller Center 另按实际站点核 | 全球商品接口图库 300–4000 px 方图，最多九张；商品描述推荐 1600×1600 方形配图，文案用目的地语言。图片文件体积以上传入口为准。[全球商品编辑接口](https://partner.tiktokshop.com/docv2/page/edit-global-product-202309) |
| Shopify／eBay | 默认图片素材候选为 1200×900，并按店铺主题或对应发布入口交付说明、正文及插图。必要时把最能帮助选购的文字提到移动端描述摘要 | 富文本可搭配插图。按照实际内容栏验证，并保留可复制的正文。[Shopify 富文本](https://help.shopify.com/en/manual/shopify-admin/productivity-tools/rich-text-editor) · [eBay 移动端描述](https://developer.ebay.com/api-docs/user-guides/static/trading-user-guide/mobile.html) |

当前预设来源查阅于 2026-12-05。此日期用于识别规格依据，商家后台的接受结果和平台审核另有实际状态。其他平台明确目标市场时，可针对支持创建的配置录入对应上架规格；平台尚未接入时明确告知，不按相似平台的上架尺寸处理。

