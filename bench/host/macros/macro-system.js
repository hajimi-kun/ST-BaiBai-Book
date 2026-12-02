// 挂在 /scripts/macros/macro-system.js 上的桩:新版宏引擎。类别名照抄酒馆 MacroRegistry 的枚举。
// 本文件被挂在别的路径下提供,所以用绝对路径引用公共模块,才能和宿主运行时拿到同一份实例。
import { registrations } from '/bench/host/registrations.js';

export const MacroCategory = Object.freeze({
    UTILITY: 'utility',
    RANDOM: 'random',
    NAMES: 'names',
    CHARACTER: 'character',
    CHAT: 'chat',
    TIME: 'time',
    VARIABLE: 'variable',
    PROMPTS: 'prompts',
    STATE: 'state',
    MISC: 'misc',
    UNCATEGORIZED: 'uncategorized',
});

/** 插件只用 macros.register(name, options)。返回 true 表示注册成功,与酒馆一致。 */
export const macros = {
    category: MacroCategory,
    register(name, options) {
        registrations.macros.push({ engine: 'experimental', name, description: String(options?.description ?? '') });
        return true;
    },
};
