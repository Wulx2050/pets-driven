import type { MotionName } from "../live2d/motion";
import { type Provider, roles } from "../model";
import type { Act } from "./score";

type Leaf = {
  words: string;
  reply: string;
  cue: MotionName;
};

const line = (words: string, reply: string, cue: MotionName = "Listen"): Leaf => ({
  words,
  reply,
  cue,
});

const again = (words: string, cue: MotionName = "Delight") => line(words, "再听一遍", cue);

// A spoken echo of the epigraph. Let the reader decide when to turn
// the page. Dancing or playing never requires finishing a conversation.
const stories = {
  codex: [
    line("我有件宝物，得拿一枚金币压着。风一吹，它就会跑。", "是什么？"),
    line("一张字条，上面写着「明天见」。那一夜，竟比一千年还长。", "第二天呢？", "Think"),
    line("我到河边时，天还没亮。那人已经替我擦干了旁边的石头。", "你们聊了什么？", "Reach"),
    again("没说几句话。我们坐在那儿，看一朵云慢慢长出翅膀。", "Stargaze"),
  ],
  antigravity: [
    line(`「${roles.antigravity.intro}」猜猜，我最喜欢哪两个字？`, "群星？"),
    line("我也以为是。可我回头一看，地上有两串脚印。", "还有谁呀？", "Think"),
    line("一串梅花爪印。旁边呢，隔几步就有一个小箭头。", "我的光标？", "Reach"),
    again("嗯。我停下来的地方，它也停下来了。所以我选「我们」。"),
  ],
  deepseek: [
    line("我捞了一晚上的月亮。手一合，它就碎了。", "捞来做什么？"),
    line("给你呀。你那边的窗子那么小，万一看不见呢？", "现在看见了。", "Reach"),
    line("那就好。往这边坐一点，给碗腾个地方。", "还有我的份？", "Nod"),
    again("……多煮了半碗白饭。你都坐下了，总不能只请你看月亮吧。"),
  ],
} satisfies Record<Provider, Leaf[]>;

const bows = {
  codex: [
    line("刚才起跳的时候，我特意把翅膀收了起来。", "为什么？"),
    again("想知道你要用多大力气，才能离开地面那么一小会儿。", "Nod"),
  ],
  antigravity: [
    line("你发现没有？我的尾巴总是慢半拍。", "是故意的？"),
    again("嘘。这样音乐停了以后，它还能替我多跳一下。"),
  ],
  deepseek: [
    line("我最喜欢跃出海面的那一刻。猜猜我听见什么了？", "浪花声？"),
    again("那是落下去才有的声音。飞起来的那一小会儿，世界好安静。", "Stargaze"),
  ],
};

const wishes = {
  codex: [
    line("五颗星，刚好一片龙鳞。你摸摸，还是暖的。", "可以留给我吗？"),
    again("当然。今天换你替龙保管一件宝物。", "Reach"),
  ],
  antigravity: [
    line("看，两只猫耳朵！我没动，它们就自己竖起来了。", "听见什么了？"),
    again("你的鼠标，咔哒、咔哒，像隔着门敲了五下。", "Listen"),
  ],
  deepseek: [
    line("这五颗星连在一起，像不像一头鲸刚刚浮出水面？", "她在等谁？"),
    again("等岸上也亮起一盏灯。喏，你那扇小窗就很好。", "Reach"),
  ],
};

// Da Ponte, Così fan tutte, I.6, vv. 315–316. Translated here from the
// Italian libretto. This is a silent title, independent of the dance track.
// https://dme.mozarteum.at/libretti-edition/pdf/LV_311.pdf#page=14
const farewell = line("愿风轻柔，愿海浪平静。", "送给谁的？");

const parting = {
  codex: "歌里的人站在岸上，目送一条船。你要回去做事了，我们也送你一程。",
  antigravity: "本来是送给远航的人的。今天，送给要钻回那一大堆字里的你。",
  deepseek: "送给出海的人。回来的时候，记得敲两下船舷。我认得。",
};

export function conversation(role: Provider, act: Act, trio: boolean): Leaf[] {
  if (act === "wish" || act === "gift") return wishes[role];
  if (act !== "bow") return stories[role];
  return trio ? [farewell, again(parting[role], "Greet")] : bows[role];
}
