// 挂在 /scripts/slash-commands/SlashCommandArgument.js 上的桩。参数类型枚举逐项照抄酒馆。
export const ARGUMENT_TYPE = Object.freeze({
    'STRING': 'string',
    'NUMBER': 'number',
    'RANGE': 'range',
    'BOOLEAN': 'bool',
    'VARIABLE_NAME': 'varname',
    'CLOSURE': 'closure',
    'SUBCOMMAND': 'subcommand',
    'LIST': 'list',
    'DICTIONARY': 'dictionary',
});

export class SlashCommandArgument {
    constructor(props) {
        Object.assign(this, props);
    }

    static fromProps(props) {
        return new this(props);
    }
}

export class SlashCommandNamedArgument extends SlashCommandArgument {}
export class SlashCommandEnumValue extends SlashCommandArgument {}
