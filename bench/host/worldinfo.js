// 示例世界书:给摘要副 API 与「排除世界书内容」设置提供可操作的数据。条目字段对齐酒馆的世界书格式。

export const WORLD_INFO = [
  {
    name: '大雍风物志',
    entries: [
      {
        uid: 0,
        key: ['临水镇'],
        keysecondary: [],
        comment: '临水镇',
        content: '临水镇是青州南部的一座水乡小镇,以悦来客栈和城隍庙闻名,镇上只有一条主街。',
        constant: false,
        position: 0,
        order: 100,
      },
      {
        uid: 1,
        key: ['春试', '贡院'],
        keysecondary: [],
        comment: '春试',
        content: '春试每三年一次,在州府贡院举行,连考三场,考中者可入国子监。',
        constant: false,
        position: 1,
        order: 100,
      },
      {
        uid: 2,
        key: [],
        keysecondary: [],
        comment: '纪年(常驻)',
        content: '当今年号为元和,今年是元和三年。',
        constant: true,
        position: 0,
        order: 10,
      },
      {
        // 命名撞上插件默认排除规则 \[mvu…\]:用来验证「排除世界书内容」确实生效
        uid: 3,
        key: ['玉佩'],
        keysecondary: [],
        comment: '[mvu] 变量框架',
        content: '<mvu>{}</mvu>',
        constant: false,
        position: 0,
        order: 50,
      },
    ],
  },
  {
    name: '西域见闻录',
    entries: [
      {
        uid: 0,
        key: ['西域', '药师'],
        keysecondary: [],
        comment: '西域药师',
        content: '西域来的药师多随身背药篓,惯看气色。',
        constant: false,
        position: 0,
        order: 100,
      },
    ],
  },
];

/** 全部世界书文件名(酒馆 getContext.getWorldInfoNames 的数据源),用于插件的「整本排除」下拉。 */
export function getWorldInfoNames() {
  return WORLD_INFO.map(book => book.name);
}

/** 照酒馆 checkWorldInfo 的口径返回激活条目(常驻 + 关键词命中)。返回 Set,条目带 world 字段。 */
export function matchWorldInfo(scanTexts) {
  const haystack = (scanTexts ?? []).join('\n').toLowerCase();
  const activated = new Set();
  for (const book of WORLD_INFO) {
    for (const entry of book.entries) {
      const hit = entry.constant || entry.key.some(k => k && haystack.includes(k.toLowerCase()));
      if (hit) activated.add({ ...entry, world: book.name });
    }
  }
  return activated;
}

/**
 * 酒馆 checkWorldInfo 的替身:插件按 allActivatedEntries 拿到带 world/comment 的条目对象,再做整本/条目名排除。
 * @param {string[]} scanText 待扫描文本(由旧到新)
 */
export async function checkWorldInfo(scanText, _maxContext = 0, _isDryRun = false) {
  return { allActivatedEntries: matchWorldInfo(scanText) };
}

/** 酒馆 getWorldInfoPrompt 的替身:返回值结构与酒馆一致,只是所有条目都落在角色前。 */
export async function getWorldInfoPrompt(scanText, _maxContext = 0, _isDryRun = false) {
  const entries = [...matchWorldInfo(scanText)];
  return {
    worldInfoBefore: entries.map(entry => entry.content).join('\n'),
    worldInfoAfter: '',
    worldInfoDepth: [],
    anBefore: [],
    anAfter: [],
  };
}
