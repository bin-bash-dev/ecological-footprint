# 高中课堂版生态足迹示意图素材

| 文件 | 说明 |
|---|---|
| `ecological-footprint-diagram.png` | 据用户提供的教材《图4-1 生态足迹示意图》用图生图重绘的课堂版，1536×1024，冻结原图兼浏览器回退，sha256 `2379eb0fd2243c3e1860665de07452b02fbab3d59cb812f47b361a39f3cc4ea7` |
| `ecological-footprint-diagram.webp` | 同一张图的 1536×1024 展示版（WebP 有损质量 85），供页面优先加载，sha256 `1f0f1748830624f69c69947381f11027f5fc4d43f8d90994dcb3cc557fad79e2` |

这是冻结的六类地类示意图。结果页在浏览器中把 WebP 展示版嵌进 SVG 动画：当前可核算足迹、地球当量和最大直接项常显在右下角，六类标签框依次高亮，最后把三项构成标到图上。浏览器不支持 WebP 或展示版加载失败时，脚本回退到冻结 PNG；“在新标签页查看原图”也始终打开 PNG。示意图和动画中的区域大小只作示意、不代表比例，也不是学生的可核算足迹。这里不收录教材原页。

WebP 由原图离线转换，不参与计算，也不在运行时请求外部服务：

```bash
convert ecological-footprint-diagram.png -strip -quality 85 -define webp:method=6 ecological-footprint-diagram.webp
```
