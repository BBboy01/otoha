# 发布指南

[CI 工作流](../.github/workflows/ci.yml)在面向 `main` 的 PR、推送到 `main`、推送 `v*` 标签和手动触发时运行。只有 `refs/tags/v*` 才会归档并创建 GitHub Release。正式附件由 macOS 构建，发布任务在 Ubuntu 下载、复验和上传。

## 准备版本

1. 同步 `main` 和已发布标签，核对上一个版本之后的提交。更新 [README](../README.md)、[使用指南](usage.md)和受影响的开发文档。
2. 同时更新 `plugin/Info.json` 的 `version` 和 `helper/Resources/Info.plist` 的 `CFBundleShortVersionString`，两个值均不带 `v`。
3. 按 Conventional Commits 提交。检查变更中没有本地构建、用户媒体、字幕、日志或凭据。以下命令在仓库根目录的同一终端执行。

```bash
git fetch origin main --tags
git status --short --branch
git diff --check origin/main...HEAD
version="$(node -p 'require("./plugin/Info.json").version')"
tag="v$version"
plutil -extract CFBundleShortVersionString raw helper/Resources/Info.plist
git tag --list "$tag"
git cliff --unreleased --strip header
```

标签列表应为空。`cliff.toml` 按提交类型生成变更说明。正式发布使用 `git cliff --latest --strip header`，不提交 `CHANGELOG.md`。

## 本地验证

```bash
work="$(mktemp -d)"
make ci PACKAGE_DIR="$work/Otoha.iinaplugin"
make archive RELEASE_TAG="$tag" PACKAGE_DIR="$work/Otoha.iinaplugin" ARCHIVE_DIR="$work"
```

`make ci` 包括插件和 Swift 测试、打包、资源和版本校验、反向校验测试及真实 helper 冒烟测试。`make archive` 会再次校验包、压缩并测试归档。构建前包目录须不存在，归档前也要确认没有同名压缩包。重复验证时使用新临时目录。涉及交互的发布另按[实机检查](development.md#实机检查)记录结果。

## 发布标签

将已验证的提交推送或合入 `main`，检查对应 CI 结果。以下命令假定本地 `HEAD` 就是要发布的 `origin/main` 提交。先检查两个提交号相同，远端不存在同名标签。

```bash
git fetch origin main --tags
git rev-parse HEAD origin/main
git ls-remote --tags origin "refs/tags/$tag"
gh run list --commit "$(git rev-parse HEAD)"
```

确认后创建附注标签并只推送该标签。

```bash
git tag -a "$tag" -m "Release $tag" HEAD
git push origin "refs/tags/$tag"
gh run list --branch "$tag" --workflow ci.yml
```

把 `<run-id>` 换成上一步列出的运行编号，用 `gh run watch <run-id> --exit-status` 跟踪标签工作流。发布任务需同时通过打包和 git-cliff 检查。它会解压验证构建产物，比较标签与插件版本，创建 Release，最后重新下载并校验已发布的附件。

## 复验公开附件

在对应标签的源码目录执行。检查正式版状态、发布说明、附件名及下载文件的 SHA-256 是否与 GitHub 返回的 `digest` 一致。

```bash
published="$(mktemp -d)"
asset="Otoha-$tag-macos-arm64.iinaplgz"
gh release view "$tag" --json tagName,url,isDraft,isPrerelease,body,assets
gh release download "$tag" --pattern "$asset" --dir "$published"
shasum -a 256 "$published/$asset"
unzip -tq "$published/$asset"
unzip -q "$published/$asset" -d "$published/package"
bash scripts/verify-plugin-package.sh "$published/package"
bash scripts/smoke-package-helper.sh "$published/package"
```

归档根目录包含插件资源和 `bin/OtohaHelper.app`。校验器对照当前源码、资源清单、helper 版本、`helper-source.sha256`、`helper-binary.sha256` 和 `helper-architecture.txt` 检查包内容。在 Apple Silicon Mac 上执行最后一项以验证实际打包的 helper。安装与 IINA 验收是单独的步骤。

## 发布异常

如果上传后复验失败，先检查 Release 是否已经公开，再核对标签指向、附件和失败步骤。确认产物有问题时，撤回错误版本，修复后提升补丁版本重新发布。不要移动或复用已公开的标签。
