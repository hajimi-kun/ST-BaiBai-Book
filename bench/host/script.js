// 挂在酒馆真实路径 /script.js 上的桩:只导出插件会动态取用的函数。
// 插件用变量持有路径再 import('/script.js'),为的是绕开打包器对本地模块的解析。
export { doNewChat } from '/bench/host/runtime.js';
