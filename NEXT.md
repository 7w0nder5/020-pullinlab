# 020 · PullInLab 续做记录

本地原型 0.1.0。没有需要保持运行的服务、下载或定时任务。当前工程没有配置远端仓库。

## 下次开机

1. 用 Microsoft Edge 打开 [docs/index.html](docs/index.html)。如有自己保存的 `PullInLab-settings.json`，点 **载入参数** 恢复这组实验输入。
2. 载入 [examples/miss-and-false-alarm.json](examples/miss-and-false-alarm.json)，点 **电容读出**。同一个 N=8 下，阶跃在 7.177 µs 触限，最长只有 5 个连续高样本，因而漏报。斜坡在 49.375 µs 报警，120 µs 观察期内没有触限。页面应同时显示两种判定。
3. 在工程目录执行下列命令核对基线。源码使用 Node.js 22 或更新版本，默认测试不需要安装额外依赖。

```sh
node --test
node tools/build.mjs --check
node tools/run.mjs examples/step.json
node tools/run.mjs examples/miss-and-false-alarm.json
```

## 当前基线

- 19 项自动化测试。默认终值 4.967 V，阶跃触限时间 8.461 µs，4 周期斜坡峰值为初始间隙的 28.25%。
- [扫描表](validation/study.json) 有 186 组工况，372 条轨迹。N=3 时误报 27 次、漏报 0 次。N=4 时误报 22 次、漏报 14 次。
- [独立积分](validation/independent.py) 和 [硬件检查](validation/hardware.py) 是单独运行的验证。工具、边界和结果见 [模型笔记](docs/model.md#验证范围)。
- 核心在 `src/lab.mjs`，界面源文件在 `web/`，离线页面由 `node tools/build.mjs` 生成。改动扫描模型后先复算 `node tools/study.mjs` 并核对差异，再更新保存的基线。不要直接编辑生成的 HTML。

## 建议下一步

先研究采样相位。当前每次都从 t=0 开始采样，同一条触限轨迹在不同采样相位下能留下多少个高样本，直接影响漏报。保持现有零相位基线不变，增加一个采样周期内的相位扫描，逐条展示判定翻转的输入。再加入寄生电容和有限带宽，区分器件运动与读出误差。

实测数据、板卡型号和引脚约束尚未提供。当前报告只覆盖理想仿真和数字逻辑验证。
