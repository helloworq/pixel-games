# 游戏合集

三个游戏共用本目录下的两张素材图：

| 素材 | 说明 |
| --- | --- |
| `texture.png` | 角色动作图集（50x37 帧） |
| `DungeonCrawl_ProjectUtumnoTileset.png` | 地牢瓦片图集（32x32） |
| `shared/touch.js` | 三个游戏共用的触屏支持（虚拟摇杆、按键、横屏提示、自动全屏） |

| 目录 | 游戏 |
| --- | --- |
| [platformer/](platformer/README.md) | 地牢冒险者：2D 横版动作闯关 |
| [td/](td/README.md) | 地牢守卫：随机地图塔防 Roguelike |
| [delve/](delve/README.md) | 深渊寻宝：随机地底挖掘探险，限时撤离 |

双击 `index.html` 打开游戏合集首页，或双击各自目录中的 `index.html` 直接运行。也可以在本目录启动本地服务后访问 `http://localhost:8000/`：

```powershell
python -m http.server 8000 --directory game
```

## 在手机上玩

三个游戏都支持触屏，在手机上会自动显示虚拟摇杆和按键（电脑上不显示）。请横屏游玩；安卓浏览器在第一次触摸时会自动进入全屏，iPhone 可以用 Safari 的「添加到主屏幕」获得全屏效果。

手机打开游戏的两种方式：

1. **局域网**：电脑和手机连同一个 WiFi，在电脑上运行下面的命令，用 `ipconfig` 查看电脑的 IPv4 地址（例如 `192.168.1.23`），手机浏览器打开 `http://192.168.1.23:8000/delve/`。第一次运行时 Windows 防火墙可能会询问，需要允许。

   ```powershell
   python -m http.server 8000 --directory game --bind 0.0.0.0
   ```

2. **放到网上**：把整个 `game` 目录上传到 GitHub Pages 等静态网站托管服务即可（在线版本：https://helloworq.github.io/pixel-games/ ）。
