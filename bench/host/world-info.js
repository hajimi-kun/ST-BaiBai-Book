// 挂在 /scripts/world-info.js 上的桩:插件动态取 checkWorldInfo(拿带元信息的激活条目对象)。
export { checkWorldInfo, getWorldInfoPrompt, getWorldInfoNames, WORLD_INFO } from '/bench/host/worldinfo.js';

/** 酒馆里记录世界书加载状态的导出对象;插件不读,保留形状以便其它脚本不出错。 */
export const world_info = {
  names: WORLD_INFO.map(book => book.name),
  globalSelect: '',
  worldInfoChar: {},
};
