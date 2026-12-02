// 斜杠命令与宏的注册簿:桩模块把插件的注册调用记在这里,控制面板据此显示注册结果。
// 独立成模块是为了让桩模块不必依赖宿主运行时,避免循环引用。
export const registrations = {
  /** SlashCommand.fromProps 的产物,带 name/helpString 等字段 */
  slash: [],
  /** { engine: 'experimental' | 'legacy', name, description } */
  macros: [],
};

export function resetRegistrations() {
  registrations.slash.length = 0;
  registrations.macros.length = 0;
}
