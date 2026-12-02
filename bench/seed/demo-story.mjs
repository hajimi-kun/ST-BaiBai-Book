// 演示剧本:假酒馆里的初始聊天、之后每按一次「发送下一条」要追加的楼层,以及每一楼对应的假模型输出。
//
// 初始聊天里的叶子用插件固化进楼层的格式(StoredDelta,见 src/memory/types.ts):
// 计划的了结引用稳定 id(plan:<叶子id>#<序号>);假模型输出用 AI 侧格式(SummaryDelta),计划用短序号 p1/p2。
// 剧情是虚构的架空古风故事,只为把各页的数据形态和边界情况铺满,不代表任何角色卡。

export const USER_NAME = '沈砚';
export const PERSONA =
  '沈砚,二十四岁,赴州府参加春试的游学书生。做事谨慎,习惯先把钱数清再开口。身上带着母亲留下的一块青玉玉佩。';

export const CHARACTER = {
  name: '陆青岚',
  avatar: 'lulan.png',
  description:
    '陆青岚,二十二岁,佩剑的游侠,右耳戴一枚银钉,左肩常背一柄窄剑。她来临水镇是为了找一个二十年前在州府开过铺子的刻玉匠人。',
  personality: '直接,不爱解释,对在意的人话会多起来。',
  scenario: '架空的大雍王朝,青州地界。主角与陆青岚在临水镇的悦来客栈相遇,一同前往州府。',
  first_mes: '', // 由 buildRichChat 填成第 0 楼正文
  mes_example: '',
};

/** 用户没有导出过变量模板时的兜底:与用户模板的顶层结构一致,保证剧本里的变量命令照样能重放。 */
export const FALLBACK_VARS_TEMPLATE = {
  json: { 女性生理和孕期: {} },
  meaning: '按角色名分表,记录每名女性角色的生理与孕期状态。字段:Is_Pregnant、Time_Scale、Cycle_Phase、Pregnancy_Risk、Gestational_Age、Physiology_Status、Recent_Behavior、Last_Settle_Date。',
  rule: '正文明确推进了时间或出现了相关情节时,才用 assign/set 更新对应角色的字段;没有变化则不输出 vars。',
};

const D1 = '元和三年三月初七';
const D2 = '元和三年三月初八';
const D3 = '元和三年三月初九';
const D4 = '元和三年三月十一';
const D5 = '元和三年三月十二';

/** 主模型按插件要求在正文首尾写的时间标签。 */
function tagged(start, end, body, items = '') {
  return `<bbs_start>${start}</bbs_start>\n${body}\n<bbs_end>${end}</bbs_end>${items}`;
}

/** 插件摘完一栋楼后会写回正文的物品旁注(由隐藏正则在显示层抹掉)。 */
function itemsNote(...lines) {
  return lines.length ? `\n<bbs_items>\n${lines.join('\n')}\n</bbs_items>` : '';
}

const USER = text => ({ who: 'user', text });
const AI = (text, leaf) => ({ who: 'ai', text, leaf });
const LONG_NPC = '来自西域昆仑山巅琉璃宫的执剑长老纳兰·阿史那·拓跋·云中鹤';
const LONG_ITEM = '一柄刻着缠枝莲纹、柄尾镶着三颗绿松石的错金短刀（陆青岚临行所赠）';

/**
 * 初始聊天的楼层。AI 楼带 leaf 的表示「已摘要」;最后一条 AI 楼不带,是正常的待摘要状态。
 * 第 6 楼带两页 swipe,第 23 楼是番外楼,用来覆盖这两种特殊形态。
 */
const INITIAL = [
  AI(
    tagged(`${D1}·酉时`, `${D1}·戌时`, '春雨下了一整天。沈砚背着行囊走进临水镇时,天色已经暗了。镇口的老槐树下挂着两盏灯笼,悦来客栈的幌子被雨打湿,贴在门框上。他推门进去,堂内只有一个妇人在拨算盘,抬头看了他一眼。'),
    {
      text: '沈砚冒雨在傍晚抵达临水镇,进了悦来客栈,堂内只有掌柜在拨算盘。',
      delta: {
        location: '青州临水镇·悦来客栈大堂',
        locationPath: ['大雍', '青州', '临水镇', '悦来客栈'],
        scenes: {
          add: [
            { path: ['大雍', '青州', '临水镇', '悦来客栈'], desc: '镇口老槐树旁的两层木楼,大堂摆六张方桌' },
            { path: ['大雍', '青州', '临水镇'], desc: '青州南部的小镇,因临水而建' },
            { path: ['大雍', '青州'], desc: '青州治所所在的大州' },
          ],
        },
        protagonist: {
          gender: '男',
          age: '二十四',
          identity: '赴州府参加春试的游学书生',
          appearance: '身量中等,眉眼清瘦,左手虎口有一道旧疤',
          outfit: '青布直裰,外罩蓑衣',
        },
      },
    },
  ),
  USER('沈砚把蓑衣上的水抖了抖,问道:「掌柜的,还有空房吗?」'),
  AI(
    tagged(`${D1}·戌时`, `${D1}·亥时`, '妇人放下算盘,说自己姓柳,人称柳三娘。楼上还剩两间房,一夜四十文。沈砚摸出钱袋数出四十文放在柜上。柳三娘收了钱,让灶上的小六儿烧一壶热水。', itemsNote('获得 铜钱 ×120', '获得 行囊')),
    {
      text: '柳三娘自称掌柜,房价一夜四十文;沈砚付了房钱,柳三娘让店里的小六儿去烧水。',
      delta: {
        npcs: {
          add: [
            {
              name: '柳三娘',
              gender: '女',
              age: '三十五六',
              relation: '客栈掌柜,收了房钱后态度客气',
              title: '悦来客栈掌柜',
              personality: '话少,算账快',
              outfit: '靛蓝布裙,腰间挂一串钥匙',
              follow: false,
              location: '悦来客栈',
              affinityInner: 0,
              affinityOuter: 1,
              affinityNote: '只是普通生意往来',
            },
            { name: '小六儿', gender: '男', age: '十三四', title: '悦来客栈的伙计', relation: '客栈伙计', follow: false, location: '悦来客栈' },
          ],
        },
        items: {
          add: [
            { name: '铜钱', qty: 120, desc: '盘缠,一串一百二十文' },
            { name: '行囊', desc: '两身换洗衣裳、笔墨和半干的书' },
            { name: '蓑衣' },
          ],
        },
        lifeDetails: {
          add: [{ subject: 'user', text: '赶路时习惯先把房钱数清再开口说话', topics: ['出行'], anchors: ['房钱'] }],
        },
      },
    },
  ),
  USER('沈砚要了一碗阳春面,特意叮嘱不要放香菜。这时门口传来脚步声,一个披斗笠的女子走进来,径直坐到了他邻桌。'),
  AI(
    tagged(`${D1}·亥时`, `${D1}·亥时三刻`, '柳三娘应了一声进了后厨。斗笠女子摘下斗笠,露出一张二十出头的脸,自称陆青岚,是来镇上找人的。她注意到沈砚放在桌上的玉佩,多看了两眼。后院忽然传来一阵脚步声,很快又没了。'),
    {
      text: '陆青岚进店,自称来镇上找人,注意到沈砚的玉佩;后院传来一阵脚步声后又安静下来。',
      delta: {
        npcs: {
          add: [
            {
              name: '陆青岚',
              gender: '女',
              age: '二十二',
              relation: '同宿客栈的旅人,对他有些好奇',
              title: '佩剑的游侠',
              desc: '眉目利落,右耳戴一枚银钉,左肩常背一柄窄剑',
              personality: '直接,不爱解释',
              outfit: '深灰劲装,外披黑色斗篷',
              important: true,
              follow: false,
              location: '悦来客栈',
              affinityInner: 1,
              affinityOuter: 0,
              affinityNote: '对玉佩好奇,但还没表态',
            },
          ],
        },
        plans: { add: [{ kind: 'suspense', content: '深夜后院的脚步声是谁发出的', createdTime: D1 }] },
        lifeDetails: { add: [{ subject: 'user', text: '不吃香菜,点面时会特意叮嘱', topics: ['饮食'], anchors: ['香菜', '阳春面'] }] },
        sceneFocus: { situation: '两人在客栈大堂各自吃面,陆青岚对玉佩留意', participants: ['沈砚', '陆青岚'], tension: '后院脚步声来路不明' },
      },
    },
  ),
  USER('沈砚把面吃完,起身向后院走去,想看看方才是谁在那里。'),
  AI(
    tagged(`${D1}·亥时三刻`, `${D1}·子时`, '后院只有一口井和几捆柴,没人。陆青岚跟了出来,说方才看见一个挑水的人翻墙走了。两人回到堂内,柳三娘已经掌灯,说后院只有更夫老周会来打水。沈砚回到房里,把玉佩解下来放在枕边。'),
    {
      text: '后院无人;陆青岚说看见挑水的人翻墙走了;柳三娘说只有更夫老周会来打水。沈砚回房把玉佩放在枕边。',
      delta: {
        items: { add: [{ name: '玉佩', desc: '母亲留下的青玉,背面刻着一个「岚」字' }] },
        knowledge: [
          { op: 'add', subject: '陆青岚', text: '看见沈砚随身带着一块青玉玉佩' },
          { op: 'add', subject: '柳三娘', text: '知道沈砚是来赶考的书生(他自己说的)' },
        ],
        npcs: { update: [{ name: '陆青岚', affinityInner: 1, affinityOuter: 1, affinityNote: '主动跟出来说明情况,态度松了些' }] },
        // 手动置顶是界面操作,这里预置一条,让档案页同时出现置顶与常规条目
        lifeDetails: { update: [{ id: 'detail:leaf_f04#0', tier: 'pinned' }] },
      },
    },
  ),
  USER('第二天一早,沈砚听柳三娘说,后院的脚印一直通到城隍庙后面,便和陆青岚一起过去看看。'),
  AI(
    tagged(`${D2}·辰时`, `${D2}·巳时`, '城隍庙的庙祝正在扫院子。听了来意,他说昨夜是更夫老周抄近路回的家,脚印是他的。陆青岚问庙祝认不认得「岚」字,庙祝摇头。出门时沈砚在门口买了三日的干粮,花了四十文。赵捕头带着两个差役从庙前经过,看了他们一眼。', itemsNote('获得 干粮 ×3', '消耗 铜钱 ×40')),
    {
      text: '庙祝证实脚印是更夫老周的;庙祝不认识「岚」字;沈砚买了干粮花四十文;赵捕头从庙前经过。',
      delta: {
        time: `${D2}·巳时`,
        location: '青州临水镇·城隍庙',
        locationPath: ['大雍', '青州', '临水镇', '城隍庙'],
        scenes: {
          add: [
            { path: ['大雍', '青州', '临水镇', '城隍庙'], desc: '镇北的小庙,一名庙祝看守' },
            { path: ['大雍', '青州', '临水镇', '临水镇衙门'], desc: '镇上的衙门,赵捕头当值' },
          ],
        },
        plans: {
          resolve: [{ id: 'plan:leaf_f04#0', outcome: 'done', reason: '庙祝证实是更夫老周抄近路' }],
          add: [{ kind: 'plan', content: '三日后赴州府参加春试', createdTime: D2, targetTime: '元和三年三月十四' }],
        },
        items: { update: [{ name: '铜钱', qty: 80 }], add: [{ name: '干粮', qty: 3, desc: '够吃三日的饼和肉干' }] },
        npcs: {
          add: [
            {
              name: '赵捕头',
              gender: '男',
              age: '四十出头',
              title: '临水镇捕头',
              relation: '查过他的路引,态度公事公办',
              personality: '多疑',
              follow: false,
              location: '临水镇衙门',
              affinityInner: -1,
              affinityOuter: 0,
              affinityNote: '对两个外地人起疑',
            },
          ],
          update: [{ name: '陆青岚', location: '城隍庙', follow: true }],
        },
        protagonist: { outfit: '青布直裰,背着行囊' },
        sceneFocus: { situation: '两人在城隍庙问完话,准备回客栈收拾', participants: ['沈砚', '陆青岚'], pendingBeat: '三日后动身去州府' },
      },
    },
  ),
  USER('回客栈的路上,陆青岚说她不喝烈酒,晚上想请沈砚喝一壶米酒,顺便聊聊那块玉佩。'),
  AI(
    tagged(`${D2}·午时`, `${D2}·未时`, '两人在客栈要了一壶米酒。陆青岚说她要找的人也姓沈,是个刻玉的匠人。柳三娘过来添酒,顺口说账本还没送去城隍庙,沈砚应下了这件事。下午沈砚在药铺买了三包伤药,备着路上用。', itemsNote('获得 伤药 ×3')),
    {
      text: '陆青岚要找一个姓沈的刻玉匠人;柳三娘提到账本没送去城隍庙,沈砚应下;下午买了三包伤药。',
      delta: {
        location: '青州临水镇·悦来客栈大堂',
        locationPath: ['大雍', '青州', '临水镇', '悦来客栈'],
        plans: { add: [{ kind: 'plan', content: '替柳三娘把账本送到城隍庙庙祝手里', createdTime: D2 }] },
        items: { add: [{ name: '伤药', qty: 3, desc: '外伤用的药粉,一包用一次' }] },
        lifeDetails: { add: [{ subject: '陆青岚', text: '不喝烈酒,只喝米酒', topics: ['饮食'], anchors: ['烈酒', '米酒'] }] },
        knowledge: [{ op: 'add', subject: '陆青岚', text: '知道沈砚的玉佩背面刻着「岚」字(他主动说的)' }],
        // 柳三娘出门办事、去向没交代:所在不明的例子,后面会写回来
        npcs: {
          update: [
            { name: '陆青岚', affinityInner: 2, affinityOuter: 1, affinityNote: '愿意主动约酒,话比昨天多' },
            { name: '柳三娘', location: '' },
          ],
        },
      },
    },
  ),
  USER('夜里沈砚翻来覆去睡不着,干脆起来把玉佩拿到灯下,想弄清那个「岚」字是谁刻的。'),
  AI(
    tagged(`${D3}·子时`, `${D3}·寅时`, '玉佩背面的「岚」字笔画很细,像是女子之手。沈砚记起父亲说过,这玉是母亲留下的。隔壁屋里陆青岚也没睡,隔着墙说,她要找的匠人二十年前在州府开过铺子。天快亮时沈砚才睡着。'),
    {
      text: '玉佩的「岚」字笔画细,沈砚想起这玉是母亲留下的;陆青岚隔着墙说她要找的匠人二十年前在州府开过铺子。',
      delta: {
        plans: { add: [{ kind: 'suspense', content: '玉佩背面的「岚」字是谁刻的,与母亲有何关系', createdTime: D3 }] },
        npcs: { update: [{ name: '赵捕头', location: '' }, { name: '柳三娘', location: '悦来客栈' }] },
        knowledge: [
          { op: 'add', subject: '赵捕头', text: '怀疑沈砚和陆青岚来历不明(路引上的印对不上)' },
          { op: 'add', subject: '陆青岚', text: '认定沈砚要找的人和自己是同一个' },
        ],
        varOps: [
          {
            op: 'assign',
            path: '女性生理和孕期',
            key: '柳三娘',
            value: {
              Is_Pregnant: false,
              Time_Scale: 'Day12',
              Cycle_Phase: '卵泡期',
              Pregnancy_Risk: 3.5,
              Gestational_Age: '',
              Physiology_Status: '连日操劳,睡眠偏少',
              Recent_Behavior: '每日在客栈掌账到深夜',
              Last_Settle_Date: 'Day10',
            },
          },
          { op: 'set', path: '行程.出发日', value: D4 },
        ],
        sceneFocus: null,
      },
    },
  ),
  USER(`${D4}一早,沈砚收拾好行李准备出发。柳三娘却说自己已经把账本送了,不用他跑一趟。`),
  AI(
    tagged(`${D4}·辰时`, `${D4}·巳时`, '沈砚把大件行李寄存在客栈,只带了干粮、伤药和玉佩。柳三娘说账本昨夜她自己送了,让沈砚不必记挂。陆青岚在镇口等他,两人一起往州府方向走。官道两旁的油菜花开得正盛。', itemsNote('失去 行李 ×1')),
    {
      text: '沈砚把行李寄存在客栈;柳三娘说账本已自己送去;两人在镇口会合,沿官道往州府去。',
      delta: {
        plans: { resolve: [{ id: 'plan:leaf_f10#0', outcome: 'cancelled', reason: '柳三娘自己把账本送了' }] },
        items: { add: [{ name: '行李', carried: false, location: '悦来客栈', desc: '寄存在客栈柜上的换洗衣裳和书箱' }] },
        scenes: { add: [{ path: ['大雍', '青州', '州府'], desc: '青州治所,春试的考场所在' }] },
        location: '青州·通往州府的官道',
        locationPath: ['大雍', '青州'],
        npcs: { update: [{ name: '柳三娘', location: '悦来客栈' }] },
        lifeDetails: { archive: ['detail:leaf_f02#0'] },
        sceneFocus: { situation: '两人沿官道并行赶路,前往州府', participants: ['沈砚', '陆青岚'], pendingBeat: '春试在三月十四开考' },
      },
    },
  ),
  USER('走了半天,天空又下起雨来。两人在路边的茶棚躲雨,沈砚这才想起伞落在了客栈。'),
  AI(
    tagged(`${D4}·未时`, `${D4}·申时`, '茶棚里坐着几个赶考的书生,正议论今年春试的主考官。陆青岚去棚后看马,回来时带了一个背着药篓的老者。老者自称姓周,是山里的药师,听口音像是从西域来的。他看了看沈砚的气色,说沈砚左臂有旧伤,不宜提重物。雨停后两人继续赶路。'),
    {
      text: '茶棚里书生议论主考官;一位西域来的药师周老者看出沈砚左臂有旧伤;雨停后两人继续赶路。',
      delta: {
        plans: { add: [{ kind: 'plan', content: '天黑前买回一把伞(伞落在了悦来客栈)', createdTime: D4, targetTime: D4 }] },
        npcs: {
          add: [
            {
              // 超长名字:检验角色卡与操作按钮在极端长度下不被挤坏
              name: LONG_NPC,
              gender: '男',
              age: '年过六旬',
              title: '西域来的药师,自称姓周',
              relation: '萍水相逢,提醒过他左臂有旧伤',
              personality: '说话慢,喜欢看人脸色',
              follow: false,
              location: '官道旁的茶棚',
            },
          ],
        },
        protagonist: { condition: '左臂有旧伤,不宜提重物' },
        knowledge: [{ op: 'add', subject: '陆青岚', text: '知道沈砚的伞落在了客栈' }],
      },
    },
  ),
  USER('傍晚两人进了州城。城门口盘查很严,赵捕头竟也在那里,说要对他们例行问话。'),
  AI(
    tagged(`${D4}·酉时`, `${D4}·戌时`, '城门盘查足足排了一个时辰。赵捕头问了沈砚的姓名和去处,记在本子上就放行了。陆青岚低声说,赵捕头是专程跟来的。入城后两人在一家名叫「望江楼」的客栈住下。陆青岚把那柄错金短刀送给了沈砚,说是路上防身用。', itemsNote(`获得 ${LONG_ITEM} ×1`)),
    {
      text: '城门盘查排队一个时辰,赵捕头问话后放行;陆青岚说他是专程跟来的;两人入住望江楼,陆青岚送了沈砚一柄错金短刀。',
      delta: {
        location: '青州州府·望江楼',
        locationPath: ['大雍', '青州', '州府', '望江楼'],
        scenes: { add: [{ path: ['大雍', '青州', '州府', '望江楼'], desc: '城东的客栈,临江' }] },
        npcs: {
          update: [
            { name: '赵捕头', location: '州府', affinityInner: -2, affinityOuter: -1, affinityNote: '专程跟到州城,明显在盯梢' },
            { name: '陆青岚', location: '州府', affinityInner: 2, affinityOuter: 2, affinityNote: '把随身的短刀都送了出去' },
          ],
        },
        items: { add: [{ name: LONG_ITEM, desc: '礼物,还没用过' }] },
        lifeDetails: { add: [{ subject: '陆青岚', text: '重要的东西习惯亲手交到对方手上', topics: ['处事'], anchors: ['亲手'] }] },
      },
    },
  ),
  USER(`${D5},沈砚在客栈院子里活动左臂,不小心拉伤了。他想抄近路出城去看看考场,结果被差役拦了回来。`),
  AI(
    tagged(`${D5}·辰时`, `${D5}·午时`, '院子里的石锁太沉,沈砚抬了两下就把左臂拉伤了,用掉一包伤药。他打算从城墙下的近道绕去城外看考场,走到一半被差役拦下,只得原路返回。回客栈的路上他买了一把新伞。', itemsNote('消耗 伤药 ×1', '获得 油纸伞 ×1')),
    {
      text: '沈砚拉伤左臂,用掉一包伤药;想抄近路出城被差役拦回;路上买了一把新伞。',
      delta: {
        plans: {
          resolve: [{ id: 'plan:leaf_f16#0', outcome: 'done', reason: '回客栈路上买了伞' }],
          add: [{ kind: 'plan', content: '抄近路出城去城外看考场', createdTime: D5 }],
        },
        items: { update: [{ name: '伤药', qty: 2 }], add: [{ name: '油纸伞', qty: 1, desc: '青州竹骨油纸伞' }] },
        protagonist: { condition: '左臂拉伤,提不起重物' },
        lifeDetails: { archive: ['detail:leaf_f10#0'] },
      },
    },
  ),
  USER('当天下午,沈砚在客栈大厅里碰见了从临水镇赶来的小六儿。小六儿说,柳三娘让他送来一个口信。'),
  AI(
    tagged(`${D5}·未时`, `${D5}·申时`, '小六儿跑得满头汗,说柳三娘让他带话:走的那天,有个操西域口音的老人来客栈打听沈砚。沈砚和陆青岚对看了一眼。陆青岚去城门打听了一圈,回来说从城墙下走不出去,近道早被堵死了。'),
    {
      text: '小六儿带来柳三娘的口信:一个操西域口音的老人来客栈打听过沈砚;陆青岚确认城墙下的近道走不通。',
      delta: {
        plans: { resolve: [{ id: 'plan:leaf_f20#0', outcome: 'failed', reason: '近道被堵死,城外去不成' }] },
        npcs: { update: [{ name: '小六儿', location: '州府' }, { name: '陆青岚', outfit: '深灰劲装,斗篷上沾了泥' }] },
        knowledge: [{ op: 'add', subject: '小六儿', text: '知道有个西域口音的老人在找沈砚(柳三娘让他带的话)' }],
        varOps: [
          { op: 'set', path: '女性生理和孕期.柳三娘.Time_Scale', value: 'Day17' },
          { op: 'set', path: '女性生理和孕期.柳三娘.Cycle_Phase', value: '黄体期' },
          {
            op: 'assign',
            path: '女性生理和孕期',
            key: '陆青岚',
            value: {
              Is_Pregnant: false,
              Time_Scale: 'Day8',
              Cycle_Phase: '卵泡期',
              Pregnancy_Risk: 0,
              Gestational_Age: '',
              Physiology_Status: '连日赶路,略有疲乏',
              Recent_Behavior: '与沈砚同行,夜间曾单独外出',
              Last_Settle_Date: 'Day6',
            },
          },
        ],
        sceneFocus: { situation: '沈砚和陆青岚在望江楼大堂商议那个西域老人的来意', participants: ['沈砚', '陆青岚', '小六儿'], tension: '有人一路跟到临水镇打听沈砚' },
      },
    },
  ),
  // 番外楼:对引擎彻底不存在,不摘要、不重放;楼内面板仍会挂上(以便取消番外)
  {
    who: 'ai',
    omit: true,
    text: tagged(`${D5}·戌时`, `${D5}·戌时`, '【小剧场】小六儿坐在望江楼的门槛上数铜板,数了三遍都数不对,最后把铜板往兜里一塞:「反正够买糖了。」'),
  },
  USER('沈砚问小六儿:「那人长什么样?」小六儿想了想,说是个高个子老头,背着一个很大的药篓。'),
  // 最新一条 AI 楼:还没有摘要,摘要页的「未摘要楼层」里会出现它
  AI(tagged(`${D5}·酉时`, `${D5}·戌时`, '小六儿比划了半天,说老头走路不快,可一转身就不见了。陆青岚把斗篷解下来搭在椅背上,说:「那个人,我见过。」窗外的江面上有船灯火次第亮起。')),
];

/** 初始聊天最后那条待摘要 AI 楼对应的假模型输出:一进测试台点「补摘」就能看到完整的落叶流程。 */
export const INITIAL_PENDING_CANNED = {
  text: '小六儿描述那老者个高、背大药篓、走路不快;陆青岚解下斗篷,说她在州府见过那个人。',
  delta: {
    npcs: {
      update: [
        { name: '小六儿', location: '望江楼', relation: '替柳三娘跑腿传话,对两人有些敬畏' },
        { name: '陆青岚', outfit: '深灰劲装,斗篷搭在椅背上' },
      ],
    },
    sceneFocus: {
      situation: '望江楼大堂,陆青岚认出打听沈砚的人,正要说在哪里见过',
      participants: ['沈砚', '陆青岚', '小六儿'],
      tension: '那个西域老人一路找到临水镇打听沈砚',
    },
  },
};

/** 第 6 楼的另一页 swipe(种子只保留第一页的叶子,翻到这一页时叶子失效、变成待摘要)。 */
const SWIPE_ALT =
  '后院的门闩是开着的。陆青岚跟出来,蹲下看了看泥地上的脚印,说至少有两个人,其中一个穿草鞋。两人回到堂内时柳三娘正在掌灯。沈砚回房把玉佩解下来,就着灯看背面那个「岚」字。';

/**
 * 压缩森林(两层):叶子 0/2 → L1,4/6 → L1,两条 L1 → L2;之后的叶子各成一条 L1。时间戳按顺序递增。
 */
const FOREST = [
  {
    id: 'sum_l1_a',
    level: 1,
    childIds: ['leaf_f00', 'leaf_f02'],
    timeStart: `${D1}·酉时`,
    timeEnd: `${D1}·亥时`,
    text: '元和三年三月初七傍晚,沈砚冒雨抵达临水镇,住进悦来客栈。掌柜柳三娘开价一夜四十文,沈砚数清房钱后付了账,店里的伙计小六儿被叫去烧水。柳三娘话不多,算账很快,对这个先数钱再开口的书生态度客气。',
  },
  {
    id: 'sum_l1_b',
    level: 1,
    childIds: ['leaf_f04', 'leaf_f06'],
    timeStart: `${D1}·亥时`,
    timeEnd: `${D1}·子时`,
    text: '当夜,佩剑的游侠陆青岚进店,自称来临水镇找人,对沈砚带在身上的青玉玉佩多看了两眼。后院传来一阵脚步声又归于安静。两人先后去后院查看,只见一口井和几捆柴;陆青岚说看见一个挑水的人翻墙走了,柳三娘则说后院只有更夫老周会来打水。沈砚回房把玉佩放在枕边。',
  },
  {
    id: 'sum_l2_a',
    level: 2,
    childIds: ['sum_l1_a', 'sum_l1_b'],
    timeStart: `${D1}·酉时`,
    timeEnd: `${D1}·子时`,
    text: '沈砚于三月初七傍晚冒雨到达临水镇,入住悦来客栈,掌柜柳三娘收了四十文房钱。同夜,来镇上找人的游侠陆青岚也住进店里,留意到沈砚母亲留下的青玉玉佩。后院的一次脚步声让两人各自起疑,查过后院一无所获,柳三娘解释只有更夫老周会来打水。两人因此有了第一次交谈。',
  },
  {
    id: 'sum_l1_c',
    level: 1,
    childIds: ['leaf_f08', 'leaf_f10'],
    timeStart: `${D2}·辰时`,
    timeEnd: `${D2}·未时`,
    text: '次日两人去城隍庙,庙祝证实夜里的脚印属于更夫老周,后院脚步声一事了结;庙祝不认识「岚」字。沈砚花四十文买了三日干粮,临水镇捕头赵捕头在庙前看了他们一眼。回客栈后陆青岚与沈砚喝米酒,说她要找一个姓沈的刻玉匠人;柳三娘提到账本没送去城隍庙,沈砚应下。下午沈砚买了三包伤药。',
  },
  {
    id: 'sum_l1_d',
    level: 1,
    childIds: ['leaf_f12', 'leaf_f14'],
    timeStart: `${D3}·子时`,
    timeEnd: `${D4}·巳时`,
    text: '初九夜里,沈砚就着灯看玉佩背面那个笔画很细的「岚」字,想起这玉是母亲留下的;隔壁的陆青岚说她要找的匠人二十年前在州府开过铺子。「岚」字的来历成了悬案。十一日一早沈砚把行李寄存在客栈,柳三娘说自己已把账本送去,他不必跑这一趟。两人在镇口会合,沿官道往州府去。',
  },
  {
    id: 'sum_l1_e',
    level: 1,
    childIds: ['leaf_f16', 'leaf_f18', 'leaf_f20'],
    timeStart: `${D4}·未时`,
    timeEnd: `${D5}·午时`,
    text: '官道途中遇雨,两人在茶棚躲雨,一位自称姓周的西域药师看出沈砚左臂有旧伤。傍晚进州城时城门盘查严密,赵捕头专程跟来问话后放行;两人入住望江楼,陆青岚把随身的错金短刀送给沈砚。十二日沈砚在院中拉伤左臂,想抄近路出城看考场却被差役拦回,回程买了一把新伞。',
  },
];

/**
 * 「发送下一条」时按顺序追加的楼层。AI 楼的 canned 是假模型被要求摘要这一楼时返回的内容(AI 侧格式)。
 */
export const CONTINUATION = [
  USER('陆青岚把杯子转了半圈,说:「那个人,我在州府见过。三个月前,他在城西的玉市上替人看货,不肯说自己姓什么。」'),
  AI(tagged(`${D5}·戌时`, `${D5}·亥时`, '陆青岚说,那老者当时手里也拿着一块青玉,成色和沈砚这块几乎一样。沈砚问她为什么不早说,她说没把握的事不说。小六儿在旁边听得直点头,又被两人的神情吓得没敢插话。'), {
    text: '陆青岚说三个月前在州府玉市见过那老者,他手里也有一块成色相近的青玉;沈砚问她为何不早说,她说没把握的事不说。',
    delta: {
      npcs: {
        update: [
          { name: LONG_NPC, location: '州府', title: '西域来的药师,在州府玉市替人看过货' },
          { name: '陆青岚', affinityInner: 2, affinityOuter: 2, affinityNote: '把没有把握的线索也说了出来' },
        ],
      },
      plans: { update: [{ id: 'p2', content: '玉佩的「岚」字与老者手中青玉的关联,以及与母亲的关系' }] },
      knowledge: [{ op: 'add', subject: '小六儿', text: '知道沈砚的玉佩可能和别人有关联(在旁边听到的)' }],
    },
  }),
  USER('沈砚决定明天一早去玉市问问。陆青岚说她也去,顺便把斗篷上的泥洗掉。'),
  AI(tagged('元和三年三月十三·辰时', '元和三年三月十三·午时', '玉市在西城,摊子沿着河摆出去半里地。问了几家,有人说那老者姓周,常年住在城外的青云观,每月初一来一次。沈砚买了一块同样的青玉料,想拿去比对。两人午后回到望江楼,赵捕头正在楼下喝茶,这回没有起身。'), {
    text: '玉市的人说老者姓周,住在城外的青云观,每月初一来一次;沈砚买了一块青玉料准备比对;回客栈时赵捕头在楼下喝茶,没有起身。',
    delta: {
      scenes: { add: [{ path: ['大雍', '青州', '州府', '青云观'], desc: '城外的道观,老者姓周的住处' }] },
      items: { add: [{ name: '青玉料', desc: '玉市买的,成色与玉佩相近' }] },
      plans: { add: [{ kind: 'plan', content: '下次初一去青云观找姓周的老者问玉佩的来历', createdTime: '元和三年三月十三', targetTime: '元和三年四月初一' }] },
      npcs: { update: [{ name: '赵捕头', location: '州府', affinityInner: -1, affinityOuter: 0, affinityNote: '不再主动盘问,但仍留意两人的动向' }] },
    },
  }),
  USER('三月十四日,沈砚进了考场。陆青岚在贡院门口等到日暮,才见他出来。'),
  AI(tagged('元和三年三月十四·辰时', '元和三年三月十四·酉时', '考完头场,沈砚走出贡院时天边只剩一线亮。陆青岚递给他一块热乎的饼,问考得如何。沈砚说策论写顺了,只是左臂抬了半天,酸得厉害。两人慢慢走回望江楼,约好后天再来看榜。'), {
    text: '沈砚考完春试头场,自述策论写得顺,左臂酸痛;陆青岚在门口等到日暮,递给他一块饼。两人约好后天来看榜。',
    delta: {
      plans: {
        resolve: [{ id: 'p1', outcome: 'done', reason: '头场已考完' }],
        add: [{ kind: 'plan', content: '后天去贡院看榜', createdTime: '元和三年三月十四', targetTime: '元和三年三月十六' }],
      },
      protagonist: { condition: '左臂拉伤未愈,写了一天字后发酸' },
      sceneFocus: { situation: '两人从贡院慢慢走回客栈', participants: ['沈砚', '陆青岚'], pendingBeat: '后天看榜' },
    },
  }),
  USER('回客栈的路上,沈砚把青玉料和玉佩并在一起对着灯笼看。两块玉的纹理几乎一样。'),
  AI(tagged('元和三年三月十四·戌时', '元和三年三月十四·亥时', '对着灯笼看了半晌,两块玉里的棉絮纹走向一模一样,像是从同一块料上解下来的。陆青岚说,她要找的那位沈姓匠人最擅长的就是「一料双解」。沈砚想起母亲留下的只有这块玉,别的什么都没有。这一夜两人谁都没有再说话。'), {
    text: '青玉料与玉佩的纹理一模一样,像同一块料上解下来的;陆青岚说她要找的沈姓匠人最擅长「一料双解」。',
    delta: {
      // 春试已了结,此时未了结计划里玉佩悬案排第一
      plans: { update: [{ id: 'p1', content: '玉佩与青玉料同出一料;沈姓匠人擅长一料双解,他是否就是刻「岚」字的人、与母亲有何关系' }] },
      knowledge: [{ op: 'add', subject: '陆青岚', text: '知道沈砚的母亲除这块玉佩外没留下别的物件(他亲口说的)' }],
    },
  }),
];

/** 生成一个圆形首字头像的 data URL,省得为假酒馆准备图片文件。 */
export function avatarDataUrl(label, color) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100"><rect width="100" height="100" fill="${color}"/><text x="50" y="58" font-size="44" text-anchor="middle" fill="#fff" font-family="serif">${label}</text></svg>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

const BASE_TS = Date.UTC(2026, 0, 5, 12, 0, 0);

function stamp(message) {
  message.send_date = message.send_date ?? new Date(BASE_TS + (message.__n ?? 0) * 60_000).toISOString();
  delete message.__n;
  return message;
}

/**
 * 把剧本楼层变成酒馆的消息对象数组。
 * @param {Array} floors 剧本楼层
 * @param {{ keepRecent?: number }} [options] keepRecent:保留最近几条 AI 楼全文,更早的已摘要楼层按插件的做法标成隐藏
 */
export function toMessages(floors, options = {}) {
  const messages = [];
  floors.forEach((floor, i) => {
    const isUser = floor.who === 'user';
    const message = {
      name: isUser ? USER_NAME : CHARACTER.name,
      is_user: isUser,
      is_system: false,
      mes: floor.text,
      swipes: [floor.text],
      swipe_id: 0,
      __n: i,
    };
    if (i === 6 && !isUser) {
      message.swipes = [floor.text, SWIPE_ALT];
    }
    if (floor.omit) message.extra = { bbs_omit: true };
    if (floor.leaf) {
      message.extra = {
        ...(message.extra ?? {}),
        bbs_leaf: {
          id: `leaf_f${String(i).padStart(2, '0')}`,
          text: floor.leaf.text,
          delta: floor.leaf.delta,
          createdAt: BASE_TS + i * 60_000 + 1000,
          swipe: 0,
          v: 1,
        },
      };
    }
    messages.push(stamp(message));
  });

  // 隐藏窗口:照插件的口径,倒数第 keepRecent 条 AI 楼之前、且已被摘要覆盖的楼层都隐藏(用户楼与 AI 楼都算)
  const keep = options.keepRecent ?? 3;
  const aiIndex = messages.map((m, i) => (!m.is_user && !m.extra?.bbs_omit ? i : -1)).filter(i => i >= 0);
  // keep=0 等于「全部可摘要」,没有保留窗口;否则从倒数第 keep 条 AI 楼起保留
  const from = aiIndex.length - keep;
  const keepStart = keep <= 0 ? messages.length : from > 0 ? aiIndex[from] : 0;
  const lastLeaf = messages.reduce((acc, m, i) => (m.extra?.bbs_leaf ? i : acc), -1);
  for (const m of messages.slice(0, Math.min(keepStart, lastLeaf + 1))) {
    m.is_system = true;
    m.extra = { ...(m.extra ?? {}), bbs_hidden: true };
  }
  return messages;
}

/** 丰满剧本:26 楼初始聊天 + 9 楼待追加。 */
export function buildRichChat(varsTemplate, chatId = 'bench-rich') {
  const first = INITIAL[0];
  return {
    chat: {
      id: chatId,
      name1: USER_NAME,
      name2: CHARACTER.name,
      characterId: 0,
      messages: toMessages(INITIAL),
      metadata: {
        baibai_book: {
          version: 3,
          summaries: FOREST.map((node, i) => ({ ...node, auto: true, createdAt: BASE_TS + 100 + i * 60_000 })),
          varsTemplate: { json: {}, meaning: '', rule: '' },
        },
      },
      firstMes: first.text,
    },
    continuation: CONTINUATION,
    extensionSettingsSeed: {
      baibai_book: { varsGlobalTemplate: varsTemplate },
    },
  };
}

/** 空白剧本:只有一条开场白、没有任何摘要,用来看各页的空状态和「开场白待摘」流程。 */
export function buildBlankChat(chatId = 'bench-blank') {
  return {
    chat: {
      id: chatId,
      name1: USER_NAME,
      name2: CHARACTER.name,
      characterId: 0,
      messages: toMessages([{ who: 'ai', text: INITIAL[0].text }], { keepRecent: 0 }),
      metadata: {},
      firstMes: INITIAL[0].text,
    },
    continuation: CONTINUATION,
    extensionSettingsSeed: {},
  };
}
