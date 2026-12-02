// 挂在 /scripts/slash-commands/SlashCommand.js 上的桩:插件只用 fromProps 把普通对象变成命令实例。
export class SlashCommand {
    static fromProps(props) {
        return Object.assign(new this(), props);
    }
}
