# 导入 LibTV 工作流

在 Lum 1.0.24 及以上的画布中，把有访问权限的 LibTV 分享项目追加为可编辑节点和连线。导入前可以查看映射结果，选择是否复制媒体素材。

## 在新电脑上使用

1. 在 Windows x64 电脑上，通过节点内的「首次使用需安装 LibTV 官方 CLI」下载 LibTV 官方客户端命令行工具。
2. 解压后将 `libtv.exe` 放在当前 Windows 用户的 `%USERPROFILE%\.libtv` 文件夹。在 PowerShell 中运行 `& "$HOME\.libtv\libtv.exe" login web --open`，按网页提示授权有权访问项目的账号。
3. 在节点里粘贴 LibTV 画布分享链接，选择「读取预览」。检查支持的节点、连线和素材，再选择「追加到画布」。

CLI 和授权按电脑及系统用户配置。项目的访问权限由 LibTV 管理。
