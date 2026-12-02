<template>
  <ol class="cliSteps">
    <li><a href="https://liblibai-web-static.liblib.cloud/cli/1.2.0/libtv-windows-amd64.zip" target="_blank" rel="noopener noreferrer">下载 LibTV 官方 CLI（Windows x64）</a>。解压后，在文件资源管理器地址栏输入 <code>%USERPROFILE%</code>，新建或打开 <code>.libtv</code> 文件夹，把 <code>libtv.exe</code> 放进去。</li>
    <li>在 PowerShell 运行以下命令，并在浏览器中登录有权访问该画布的 LibTV 账号。
      <code class="loginCommand">&amp; "$HOME\.libtv\libtv.exe" login web --open</code>
    </li>
    <li>回到 Lum，粘贴画布分享链接，点击「读取预览」。核对节点和连线后点击「追加到画布」。</li>
  </ol>
</template>

<style scoped>
.cliSteps { margin: 6px 0 0; padding-inline-start: 1.5em; font-size: 13px; line-height: 1.6; user-select: text; overflow-wrap: anywhere; }
.cliSteps li + li { margin-top: 6px; }
.cliSteps a { color: var(--el-color-primary); text-decoration: underline; text-underline-offset: 2px; }
.cliSteps code { font-size: 0.95em; }
.loginCommand { display: block; margin-block: 4px; padding: 4px 8px; border-radius: 4px; background: var(--el-fill-color); user-select: all; }
</style>
