# 让别人玩到：部署方案

推荐顺序：GitHub Pages → Cloudflare Pages → Netlify / Vercel → itch.io。

## 方案一：GitHub Pages（免费、带对外域名）

部署后会得到一个公网地址：

`https://<你的 GitHub 用户名>.github.io/xiangqi-3a/`

步骤：

```bash
cd xiangqi-3a
git init
git add .
git commit -m "feat: 墨影棋局 3D 中国象棋"
git branch -M main
git remote add origin https://github.com/<你的用户名>/xiangqi-3a.git
git push -u origin main
```

然后在 GitHub 仓库页面：

1. 打开 **Settings → Pages**
2. **Build and deployment → Source** 选择 **GitHub Actions**
3. 等待 **Actions** 里的 “Deploy to GitHub Pages” 变绿
4. 访问 `https://<你的用户名>.github.io/xiangqi-3a/`

项目已包含 `.github/workflows/deploy.yml`，并设置为相对路径构建，能直接部署在仓库子路径下。`npm run build` 之后还会自动校验 WASM 与 NNUE 网络是否完整。

> GitHub Pages 免费、稳定、适合公开分享；国内访问可能较慢，若主要给国内用户，可同时部署 Cloudflare Pages 作为备用地址。

## 方案二：Cloudflare Pages（免费、速度对国内更友好）

1. 注册 / 登录 Cloudflare，进入 **Workers & Pages → Create → Pages → Connect to Git**
2. 选择上面的 GitHub 仓库
3. 构建设置：
   - Framework preset: `Vite`
   - Build command: `npm run build`
   - Build output directory: `dist`
4. 部署完成后会得到 `https://<项目名>.pages.dev` 的域名

## 方案三：Netlify / Vercel（最省事）

**Netlify：**

```bash
npm run build
```

把 `dist` 文件夹拖到 <https://app.netlify.com/drop>，几秒后得到公网地址。

或连接仓库，设置：

- Build command: `npm run build`
- Publish directory: `dist`

**Vercel：**

- 导入 GitHub 仓库
- Framework: Vite
- Build command: `npm run build`
- Output directory: `dist`

## 方案四：itch.io（适合发给玩家，支持 HTML5 直接玩）

1. 执行 `npm run build`
2. 把 `dist` 文件夹压缩成 ZIP
3. 在 itch.io 新建项目，Kind of project 选择 **HTML**，上传 ZIP
4. 勾选 **This file will be played in the browser**，保存并发布

## 发布前自检

```bash
npm test
npm run build
npm run preview
```

浏览器访问 `http://127.0.0.1:4173`，确认：

- 开始对弈后 AI 能正常落子
- 切换“特级大师”时状态栏显示搜索层数
- 点击“音效”后背景音乐与落子音效正常
- 手机竖屏下棋盘与面板不遮挡

## 注意事项

- 项目体积约 8 MB，其中 NNUE 网络约 4.7 MB；首次思考会加载，之后浏览器缓存。
- 如果部署到子路径，请使用 `https://<域名>/<路径>/` 访问，不要直接双击 `index.html`（浏览器会拦截模块脚本）。
- 发布到 B 站时，简介中填写实际部署后的地址，而不是本地 `127.0.0.1`。
