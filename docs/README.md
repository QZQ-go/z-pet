# Docs 目录说明

`docs/` 用来存放项目的长期文档与长期规范，主要如下

- 当前代码的架构
- 当前某个模块的设计规范

重要：注意，如果你当前需要改动某个模块，一定要读该模块的设计规范再下刀
其他的文档按需读取即可，每个目录下（除了superpowers）都有索引文件，可以帮助你定位文档

## 当前目录结构

```text
docs/
├── architecture/
├── design/
└── superpowers/
    ├── plans/
    └── specs/
```

## 子目录职责

### `architecture/`

存放项目架构：

- `overview.md`：项目整体架构概览
- `pet-runtime.md`：桌宠运行时相关设计，负责桌宠一切美术表现相关调度
- `control-surface.md`：控制面或交互入口设计，在本项目中主要指右键菜单栏与控制面板
- `ai-gateway.md`：AI 接入层相关设计，暂时未开发

### `design/`

某个组件的设计规范与说明

当前示例：

- `desktop-pet-ui-design.md`：桌宠 UI 设计
- `pet-appearance-design.md`：桌宠外观设计

### `superpowers/`

该目录由agents的skill产生（通常是在设计某个大组件的时候）
该目录的文档仅做追溯使用，可能会存放某些过时的设计，需要时进行搜索查阅即可

