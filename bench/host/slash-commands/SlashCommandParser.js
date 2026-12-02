// 挂在 /scripts/slash-commands/SlashCommandParser.js 上的桩:插件用 addCommandObject 注册 /bbs-get。
// 本文件被挂在别的路径下提供,所以用绝对路径引用公共模块,才能和宿主运行时拿到同一份实例。
import { registrations } from '/bench/host/registrations.js';

export class SlashCommandParser {
    /** 命令名 → 命令实例(与酒馆同名的静态表;宿主的斜杠执行器据此转发) */
    static commands = {};
    static helpJson = {};

    /** 登记一条命令。返回 true 表示成功,与酒馆一致。 */
    static addCommandObject(command) {
        const name = String(command?.name ?? '').trim().toLowerCase();
        if (!name) throw new Error('Slash command requires a name!');
        this.commands[name] = command;
        this.helpJson[name] = { name, help: command.helpString ?? '' };
        registrations.slash.push(command);
        return true;
    }
}
