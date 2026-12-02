// 测试台配置:默认值集中在这里,环境变量可覆盖。
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));

export const BENCH_DIR = here;
export const REPO_ROOT = path.resolve(here, '..');
export const EXT_NAME = 'ST-BaiBai-Book';

/**
 * 酒馆安装目录。测试台只读取三类文件,不读 settings.json 等其它用户数据,也不写任何东西:
 * public/ 下的样式、字体、图标与库文件;data/<用户>/themes/ 下的主题;default/content/backgrounds/ 下的背景图。
 */
export const ST_ROOT = (process.env.BBS_BENCH_ST_ROOT || 'E:/GitHub/SillyTavern').trim();
export const ST_PUBLIC = path.join(ST_ROOT, 'public');
export const ST_DATA = path.join(ST_ROOT, 'data');
/** 酒馆自带背景图的位置:不在 public/ 下(酒馆由服务端路由把自带与用户背景合并对外提供),所以单独映射。 */
export const ST_DEFAULT_BACKGROUNDS = path.join(ST_ROOT, 'default', 'content', 'backgrounds');

/** 固定端口:测试台状态存在浏览器 localStorage,按源(主机+端口)隔离,端口一变状态就找不回。 */
export const HOST = '127.0.0.1';
export const PORT = Number(process.env.BBS_BENCH_PORT) || 18790;
export const ORIGIN = `http://${HOST}:${PORT}`;

/** 测试台专用构建产物目录。放在 .preview/ 下:仓库已忽略该目录,不会污染需要提交的 dist/。 */
export const BUILD_OUT = path.join(REPO_ROOT, '.preview', 'dist');
/** 悬浮球自定义图片等上传文件的落盘目录(同样在 .preview/ 下)。 */
export const UPLOAD_DIR = path.join(REPO_ROOT, '.preview', 'bench-uploads');

/** 工作区里用户自己导出的变量模板(不在仓库内,只在运行时读取,不会被提交)。 */
export const USER_VARS_TEMPLATE = path.resolve(REPO_ROOT, '..', 'baibaibook-vars.json');

export const OPEN_BROWSER = process.env.BBS_BENCH_OPEN !== '0';

export function stPublicExists() {
  return fs.existsSync(path.join(ST_PUBLIC, 'style.css'));
}
