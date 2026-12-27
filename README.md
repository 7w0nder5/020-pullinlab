# 020 · PullInLab

**同样升到 4.967 V，为什么一种驱动会撞上限位，另一种只走了间隙的 28%？**

[English](README.en.md) · [打开单文件实验台](docs/index.html) · [模型与误差](docs/model.md) · [开发进度](NEXT.md)

下载后用 Microsoft Edge 打开 `docs/index.html`。离线包也可直接打开解压目录中的 `PullInLab.html`。页面内置中英文、数值计算和扫描表，运行时无需服务器、账户或安装依赖。

![默认工况。橙线在 8.46 微秒触限，青线在平衡点附近振荡。](docs/overview.png)

## 三个可以亲手复现的现象

1. 选 **阶跃触限**，点 **前 2T**。橙线瞬时通电，青线用 40 µs 升到相同终值。拖动时间轴，观察剩余间隙和电容。再切换到 **平衡分支**，检查该电压下的两个静态解。
2. 选 **报警反例** 和 **电容读出**。在 91% 静态拉入电压、零阻尼下，阶跃在 5.625 µs 报警，动极板随后回落。报警会保持到本轮结束。
3. 滚到第 03 区，把连续越阈点数从 3 改为 4，点 **回放漏报**。有些轨迹在第 4 个高样本到来前已经触限。

默认器件的初始间隙为 2 µm，极板面积为 10,000 µm²，刚度为 1 N/m，固有频率为 100 kHz，阻尼比为 0.025。以下结果来自 [同一份输入](examples/step.json)，观察窗口为 120 µs。

| 驱动 | 首次报警 | 到达 80% 限位 | 峰值位移 / 间隙 |
| --- | ---: | ---: | ---: |
| 阶跃 | 5.625 µs | 8.461 µs | 80.00% |
| 4 周期线性升压 | 未报警 | 未触限 | 28.25% |

**保存参数** 会导出 JSON。下次点 **载入参数** 即可复算。顶栏 CSV 随当前视图导出位移、电容采样或静态平衡分支。两个扫描区各有独立的 CSV。页面关闭后不会自动保留修改。

## 报警器要连续看见几个高样本？

固定默认器件与上升时间，在 6 档阻尼、31 档电压下各算两条轨迹。点击第 02 区色块会加载对应的整组参数。上方自由调参不改变这张基准表。

![186 组扫描和报警器连续越阈点数的影响](docs/grid.png)

| 连续点数 N | 误报 / 202 条未触限轨迹 | 漏报 / 170 条触限轨迹 |
| ---: | ---: | ---: |
| 1 | 29 | 0 |
| 2 | 28 | 0 |
| 3 | 27 | 0 |
| 4 | 22 | 14 |
| 8 | 11 | 130 |
| 16 | 0 | 166 |

多等一个样本从 N=3 到 N=4，少了 5 次误报，增加了 14 次漏报。计数只描述这 372 条固定输入，不能外推为实际器件的失效率。触限指位移到达初始间隙的 80%，此时停止积分。未触限仅覆盖前 12 个固有周期。

## 本地复算

在工程根目录使用 Node.js 22 或更新版本。前端与数值核心无第三方依赖。

```sh
node --test
node tools/run.mjs examples/step.json
node tools/run.mjs examples/step.json --csv
node tools/run.mjs examples/step.json --sensor
node tools/run.mjs examples/step.json --branch
node tools/study.mjs
node tools/build.mjs --check
```

- [数值核心](src/lab.mjs) 与 [浏览器界面](web/app.js) 共用相同的计算函数。修改源码后用 `node tools/build.mjs` 生成页面。
- [扫描记录](validation/study.json) 由 `tools/study.mjs` 输出。测试会重算每一格，核对两种驱动和全部 16 档报警设置。
- [独立数值对照](validation/reference.json) 来自 SciPy 在 SI 单位下的 20 次积分。复算用 `python -B validation/independent.py`。
- [数字电路](rtl/cap_trip.sv) 与综合后的通用网表分别核对 920,273 个时钟周期，记录见 [hardware.json](validation/hardware.json)。使用 Icarus Verilog 和 Yosys 运行 `python -B validation/hardware.py`。证明范围和可选工具见 [验证说明](docs/model.md#验证范围)。
- 使用 `python -B tools/package.py` 在 `out/` 生成带源码和 SHA-256 清单的离线压缩包。可在命令末尾指定其他输出目录，脚本保留已有的不同版本文件。

本地原型 0.1.0。全部器件输入均为示例值，尚无实物测量、布局布线或板级验证。
