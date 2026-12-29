# 可编程阈值报警器

`rtl/threshold_trip.sv` 是与原有 `cap_trip` 并存的独立模块。模块名为
`threshold_trip`。输入样本与阈值均为无符号 13 位码。模块没有模拟前端，
只处理同步采样码。

## 帧与优先级

时钟上升沿的优先级严格为 `reset > arm > valid`。

- `reset` 恢复 N = 1、阈值 1536，并清空计数、报警、首次报警索引和溢出。
- `arm` 锁存 `hold_minus_one + 1` 与 `threshold`，并清空当前帧。该拍不接收样本。
- `valid = 0` 不接收样本，计数、报警、索引与溢出保持。`first_trip` 在该拍为 0。
- `valid = 1` 接收一个有效样本。只有有效样本参与连续计数和索引。

`hold_minus_one` 的 0 至 15 分别表示 N = 1 至 16。配置只在 `arm` 时锁存，
帧中改变输入端的阈值或 N 不会改变当前帧。

## 报警、索引与饱和

当 `sample >= threshold` 时，`run_length` 增加，最大为当前 N。低样本把
`run_length` 清零。首次达到 N 时，`alarm` 置 1 并保持到下一次 `reset` 或
`arm`。`first_trip` 只在首次达到 N 的物理时钟拍为 1，随后恢复为 0。

`first_index` 保存首次报警样本在本帧有效样本序列中的 0 起始编号。未报警时
为 0。编号 0 至 254 原样保存。编号 255 及以后保存为 255。

模块内部把“此前已经接收的有效样本数”饱和在 256。第 256 个有效输入的
0 起始编号为 255，此时 `overflow` 仍为 0。第 257 个有效输入到来时，
`overflow` 置 1 并保持到下一次清帧。若首次报警发生在第 257 个有效输入或
之后，`first_index` 为 255。

默认阈值 1536 与 `cap_trip` 的固定判定 `sample >= 13'd1536` 一致。N 的
编码和连续高样本饱和规则也保持一致。

## 验证入口

- `rtl/threshold_reference.sv` 使用 16 位高样本历史、掩码和独立有效样本计数。
- `rtl/threshold_tb.sv` 从 `threshold_trace.txt` 读取逐拍期望值。
- `rtl/threshold_prove.ys` 证明复位建立等价状态，并证明任意等价状态经过一拍
  任意输入后仍等价。
- `rtl/threshold_synth.ys` 生成通用综合网表
  `out/threshold-validation/threshold_netlist.v`。
- `rtl/threshold_ice40.ys` 生成 iCE40 资源 JSON
  `out/threshold-validation/threshold_ice40.json`。

完整驱动、真实样本回放、随机序列、通用网表回放、工具版本和结果摘要由
`validation/threshold*` 保存。

## 边界

验证覆盖同步二值语义、输入暂停、复位、重新装载、阈值边界、N = 1 至 16、
索引饱和与第 257 个有效输入的溢出。模块没有跨时钟域同步、亚稳态防护、
输入去毛刺、时钟复位树、布局布线、时序收敛、功耗或实板测量。接入实际 ADC
时需要在系统边界另行保证时钟域、码宽、无符号解释和 `valid` 协议。
