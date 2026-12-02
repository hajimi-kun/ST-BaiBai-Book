// 挂在 /scripts/macros.js 上的桩:旧版宏引擎(MacrosParser)。
// 插件只有在旧版酒馆(experimental_macro_engine 关闭)时才会用到它。
// 本文件被挂在别的路径下提供,所以用绝对路径引用公共模块,才能和宿主运行时拿到同一份实例。
import { registrations } from '/bench/host/registrations.js';

export class MacrosParser {
    /** 注册固定宏。返回 true 表示成功,与酒馆一致。 */
    static registerMacro(name, handler, description) {
        registrations.macros.push({ engine: 'legacy', name, description: String(description ?? '') });
        return true;
    }

    /** 测试台只需要展开插件会用到的几个宏。 */
    static substitute(content, _postProcessFn) {
        return String(content ?? '');
    }
}
