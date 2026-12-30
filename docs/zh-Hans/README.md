# Stark Solution（简体中文）

**StarkProof** 是面向编码代理和 DeepSeek Harness（DSH）的本地回归验证工具。它接收两个不可变的 Git 提交和明确选择的测试，在两个可丢弃的独立工作树中运行相同测试，只有在基准提交上断言失败（或在非严格模式下异常失败）且在候选提交上通过时，才返回 `verified`。

`verified` 只覆盖选定的测试，不证明整个补丁的正确性。

## 结论与退出码

| 结论 | 退出码 | 含义 |
| --- | --- | --- |
| `verified` | 0 | 选定测试在基准上失败，在候选上通过，且没有使结果失效的条件。 |
| `not_verified` | 1 | 两侧都运行了，但没有出现该转换（通过/通过、失败/失败、回归、跳过、测试缺失、无生产代码变更）。 |
| `inconclusive` | 2 | 证据不能安全分类：收集/初始化错误、超时、输出上限、运行器崩溃、退出码不一致、重试、重复运行不稳定、控制运行分歧、顺序依赖。 |
| `blocked` | 3 | 验证未运行：输入无效、审批被拒绝/取消/不可用、被取消、依赖缺失、未发现测试、工作树失败。 |
| `error` | 4 | 内部错误，包括清理失败。清理失败时绝不会返回 `verified`。 |

## 安装

要求 Node.js `^24.22.3 || >=26.13.1`、Git；DSH 插件要求 DSH `>=0.4.0-rc.2 <0.5.0-0`。

```sh
npx --yes -p dsh-stark-solution stark-proof --help
```

### DSH 插件

```sh
dsh plugin --profile demo add dsh-stark-solution
dsh --profile demo --dump-config
```

配置转储中应包含 `# == dsh-stark-solution`。插件注册 `stark_proof` 工具，并在运行任何仓库测试代码前请求 DSH 一次性审批。只有 `allowed-once` 会继续；其他结果返回结构化的 `blocked` 结果。

### 命令行

```sh
stark-proof prove --repo . --base <基准SHA> --candidate <候选SHA> \
  --test test/regression.test.mjs --test 'test/unit.test.mjs#测试名称'
```

支持 `--format json|markdown|ctrf|junit|sarif`、`--out`、`--out-dir`、`--timeout-ms`、`--repeats`、`--strict-assertions`、`--keep-logs`、`--control-run`、`--isolation-check`、`--dependency-policy`、`--profile`、`--also-run`。其他命令：`explain`、`schema --version 2`、`adapters`、`mutate`、`mcp --allow-unattended`。

内置适配器：`node-test-reporter-v2`、`pytest-junit-v1`、`vitest-json-v1`、`jest-json-v1`、`go-test-json-v1`，以及自定义配置使用的 `junit-xml-v1`。

配置优先级：命令行参数 > 仓库 `.stark-solution/config.json` > 用户 `~/.config/stark-proof/config.json` > 内置默认值。

## 安全边界

- 工作树只隔离检出状态，不是安全沙箱；测试以当前操作系统用户身份运行。
- 不会修改主检出目录；无论成功、失败、超时还是取消，临时工作树都会被清理。
- 不会静默安装依赖；`link-primary` 仅在锁文件一致时链接已有依赖目录，`approved-setup` 只运行审批中列出的显式命令。
- 报告和工具结果会遮蔽常见密钥模式；遮蔽是尽力而为，不是保证。

更多内容见英文 [README](../../README.md)、[配置文档](../config.md)、[适配器文档](../adapters.md) 和 [原因代码表](../reason-codes.md)。
