# Changelog

## [2.2.1](https://github.com/reymooy27/infinite/compare/infinite-v2.2.0...infinite-v2.2.1) (2027-01-02)


### Bug Fixes

* refresh harness models and restore sessions ([#173](https://github.com/reymooy27/infinite/issues/173)) ([9389fa8](https://github.com/reymooy27/infinite/commit/9389fa8ef95c2a64fa743fb8a105f8c92ac38630))

## [2.2.0](https://github.com/reymooy27/infinite/compare/infinite-v2.1.1...infinite-v2.2.0) (2027-01-02)


### Features

* **notifications:** show in-app snackbar for alerts ([#170](https://github.com/reymooy27/infinite/issues/170)) ([7dc1c83](https://github.com/reymooy27/infinite/commit/7dc1c83c6facb3360583113fa9d09cba2b103c13))


### Bug Fixes

* preserve threads across harness switches ([#171](https://github.com/reymooy27/infinite/issues/171)) ([6582e21](https://github.com/reymooy27/infinite/commit/6582e21fa68d8e29fcb2db0e8e55fb2ca72cf4b5))

## [2.1.1](https://github.com/reymooy27/infinite/compare/infinite-v2.1.0...infinite-v2.1.1) (2027-01-01)


### Bug Fixes

* **docker:** make opencode mount rw for WAL ([#168](https://github.com/reymooy27/infinite/issues/168)) ([ba4d565](https://github.com/reymooy27/infinite/commit/ba4d565ac581424cbeaaa056dc59a134bb86d70d))

## [2.1.0](https://github.com/reymooy27/infinite/compare/infinite-v2.0.0...infinite-v2.1.0) (2027-01-01)


### Features

* **preview:** support rust go android projects ([89cfd50](https://github.com/reymooy27/infinite/commit/89cfd50d73de34399f9d9fe395ed9e8632633ab0))
* **preview:** support rust go android projects ([dd633a8](https://github.com/reymooy27/infinite/commit/dd633a89f261d0af85e37357ce4b5c91598610b3))


### Bug Fixes

* **preview:** expose Docker port 3000 ([a801ab6](https://github.com/reymooy27/infinite/commit/a801ab61c696089117bad3cba273b67c2c26a01e))

## [2.0.0](https://github.com/reymooy27/infinite/compare/infinite-v1.34.1...infinite-v2.0.0) (2026-12-31)


### ⚠ BREAKING CHANGES

* **voice:** replace whisper.cpp with tinyasr
* remove parallel agents panel
* remove access and audit feature

### Features

* add agent orchestration core ([7235412](https://github.com/reymooy27/infinite/commit/72354123c550fc6792bb0e079f3ee610bcc95f62))
* add agent orchestration workspace ([807346c](https://github.com/reymooy27/infinite/commit/807346c12357bcaee23cca09120e3ea5f48c5cb4))
* add orchestrator workspace panel ([07de982](https://github.com/reymooy27/infinite/commit/07de9828cedc1913238370662e7ed3ec91f22eb1))
* focus agent with new session on plugin play ([f844ce4](https://github.com/reymooy27/infinite/commit/f844ce463d4265062ca904e46d0d01bbecc41c89))
* **omp:** put FreePi free models first ([6a1205b](https://github.com/reymooy27/infinite/commit/6a1205b85f3c88b68c4ecd73832c5e94e0d150ae))
* remove access and audit feature ([bd9a235](https://github.com/reymooy27/infinite/commit/bd9a235f80178349b9917374ccd88c8e833b9990))
* remove parallel agents panel ([232158d](https://github.com/reymooy27/infinite/commit/232158dec19c896ba3b0f9c2a87419f4b6b25396))
* **voice:** replace whisper.cpp with tinyasr ([0aa7468](https://github.com/reymooy27/infinite/commit/0aa746864014a8955c3703447d00738a2276dc99))


### Bug Fixes

* add orchestration db migration ([cc6e05b](https://github.com/reymooy27/infinite/commit/cc6e05b0e34eb222cf3370e885f4ba2e540aba3c))
* **hostd:** stop one-shot CLIs waiting on stdin ([03a5c9b](https://github.com/reymooy27/infinite/commit/03a5c9b57d2918c76b501d23e7799a6e23424ae4))
* **hostd:** stop one-shot CLIs waiting on stdin ([591588d](https://github.com/reymooy27/infinite/commit/591588d4fbfa724f1ba930dc3e94fbe737eb8cc6))
* **models:** keep every provider in cached catalog ([f776780](https://github.com/reymooy27/infinite/commit/f7767800ed2523646934e202c7e971e8d06dffe4))
* **preview:** hand the browser a reachable preview url ([8dd69f9](https://github.com/reymooy27/infinite/commit/8dd69f9f2bfc8a41e6e75b8a5b62b21671e1b2fd))
* **preview:** hand the browser a reachable preview url ([7818f60](https://github.com/reymooy27/infinite/commit/7818f60c3b6154fc357fd6c94735b0bb2ad0742e))
* **preview:** kill full process tree on stop ([1967f4b](https://github.com/reymooy27/infinite/commit/1967f4b0ae9d13da4add2f274da041e630391de6))
* **voice:** drop unused setup imports ([c38f240](https://github.com/reymooy27/infinite/commit/c38f2401093155e65160bb6062e3d6c4d684980a))

## [1.34.1](https://github.com/reymooy27/infinite/compare/infinite-v1.34.0...infinite-v1.34.1) (2026-12-29)


### Bug Fixes

* **agent-config:** read all config files in one ssh command ([83b56e4](https://github.com/reymooy27/infinite/commit/83b56e4ff91883461c693b0e3d30b534d00a74b1))
* **agent-config:** read all config files in one ssh command ([c8a18c9](https://github.com/reymooy27/infinite/commit/c8a18c96f44f347114d84f5b7a5a046a5b167649))
* **agent-config:** stop the poller from wiping unsaved edits ([2b9c03d](https://github.com/reymooy27/infinite/commit/2b9c03d055adf7e396108de2150d6f5fdebb635f))
* **agent-config:** stop the poller from wiping unsaved edits ([580dd49](https://github.com/reymooy27/infinite/commit/580dd49d600f8b2f15139b3bb0fcddd73bee9305))
* **layout:** declare activeTabId before it is used ([4e17c18](https://github.com/reymooy27/infinite/commit/4e17c189acefdd61260092e0159b4b3025e0beb6))
* **layout:** declare activeTabId before it is used ([827b506](https://github.com/reymooy27/infinite/commit/827b50682f5dcd7a0bdb6935949ba16f4a1ad8dd))
* **ssh:** reuse pooled connections for one-shot commands ([64b5730](https://github.com/reymooy27/infinite/commit/64b5730dc746c49aec52be3e9b6637484086eeb8))
* **ssh:** reuse pooled connections for one-shot commands ([9bb0a39](https://github.com/reymooy27/infinite/commit/9bb0a39535e89ba11ee1c4e9c25f149197756544))

## [1.34.0](https://github.com/reymooy27/infinite/compare/infinite-v1.33.0...infinite-v1.34.0) (2026-12-28)


### Features

* **omp:** add FreePi models to picker ([4db7919](https://github.com/reymooy27/infinite/commit/4db791960a14fe0c72c27e0abb3b4d08bfb105fa))


### Bug Fixes

* **editor:** drop duplicated reveal state in FileExplorer ([72ffb87](https://github.com/reymooy27/infinite/commit/72ffb8748281c5d13e7de13f6e2b04af45a51f7e))
* **editor:** repair duplicated reveal state in FileExplorer ([f50f271](https://github.com/reymooy27/infinite/commit/f50f2714be1f1c27367287c205c481fade9b9b9a))

## [1.33.0](https://github.com/reymooy27/infinite/compare/infinite-v1.32.0...infinite-v1.33.0) (2026-12-28)


### Features

* add agent config panel ([c2c8cc7](https://github.com/reymooy27/infinite/commit/c2c8cc715e8e2f7e51382e28b3a4a58caccee97b))
* add automation and plugin presets ([5f87dde](https://github.com/reymooy27/infinite/commit/5f87dde0d92e1e5a8be5844741eaf84498e4167e))
* add parallel agents panel ([484afce](https://github.com/reymooy27/infinite/commit/484afce0d9d80988ce329d40b4f676bb058e047d))
* add preview server manager ([7419ad6](https://github.com/reymooy27/infinite/commit/7419ad647d39243f5b904ef5ec18d8bfbd72e07c))
* add role access and audit log ([b9be3cb](https://github.com/reymooy27/infinite/commit/b9be3cbd71c45b5e712b9f661e49c5fcd95270bd))
* add task dashboard with PR CI ([836ba84](https://github.com/reymooy27/infinite/commit/836ba848e0e5f4d240076fc7d71bb0a1242fd693))
* add task runner and checks panel ([32c7b74](https://github.com/reymooy27/infinite/commit/32c7b743a8c02dcb3d1b9fc9d962881ddd798163))
* content search and agent context ([c84a347](https://github.com/reymooy27/infinite/commit/c84a347fdd97cc75ca01c7a8974ec6788dc748c6))
* diagnostics and problems panel ([b858a3a](https://github.com/reymooy27/infinite/commit/b858a3a4baefad0c46816e1072ab30b3a5547ad4))

## [1.32.0](https://github.com/reymooy27/infinite/compare/infinite-v1.31.0...infinite-v1.32.0) (2026-12-28)


### Features

* add cost budget controls ([74f0637](https://github.com/reymooy27/infinite/commit/74f063703a2f3a4b2ec4107f2bdaecc2dbb4bad5))
* add cost budget controls ([4727710](https://github.com/reymooy27/infinite/commit/472771041ff0f67d3cd56cefea6d56bf8e17f8a5))
* add editor tabs and quick open ([5fa6b95](https://github.com/reymooy27/infinite/commit/5fa6b956b33c7c9a52fcae4572eae3df30cd9c19))
* add editor tabs and quick open ([4d33b68](https://github.com/reymooy27/infinite/commit/4d33b68e23523d7f5f86248259f640a15b00a3ef))
* add global command palette ([12a2baa](https://github.com/reymooy27/infinite/commit/12a2baa28562ca4c926a2e08ec54b61b4673bc8b))
* add global command palette ([0505248](https://github.com/reymooy27/infinite/commit/05052489cd1e3af74dc7725271c0c026ff1b634a))
* add notification center inbox ([982d909](https://github.com/reymooy27/infinite/commit/982d909f149ed54e4ce32ae53b3f679ffb1f408b))
* add notification center inbox ([a5978b0](https://github.com/reymooy27/infinite/commit/a5978b0bfa94e93026d5f97949a3adca1f620a41))
* add project memory panel ([9a053b0](https://github.com/reymooy27/infinite/commit/9a053b043c51102ae2c4e038f327b65dc6deddf5))
* add project memory panel ([28edd35](https://github.com/reymooy27/infinite/commit/28edd35214e5cb638cf693740488a2206d9f6905))
* agent harness, verify loop, and mobile terminal/list fixes ([ab87ae8](https://github.com/reymooy27/infinite/commit/ab87ae892bd2a8b0536df7ac985c2b10520545bb))
* **mobile:** use app quick bar above keyboard ([f4bed32](https://github.com/reymooy27/infinite/commit/f4bed328238c4202b5ac8bb82dba05536a339992))
* **sidebar:** add per-project view mode ([4918d93](https://github.com/reymooy27/infinite/commit/4918d93e4faf4714a59cc3a15a6832f8054916c2))
* **sidebar:** add per-project view mode ([df0101a](https://github.com/reymooy27/infinite/commit/df0101a5ab9b8faee6d4e0dde372935de075c549))
* sort projects by last accessed time ([6dd2684](https://github.com/reymooy27/infinite/commit/6dd2684d29452a56d9213034a1cd8e9f6e68810b))


### Bug Fixes

* make sqlite project access migration safe ([41cf1ef](https://github.com/reymooy27/infinite/commit/41cf1efc73a3b11173075ae4abdebcaf328c66da))
* **mobile:** avoid double keyboard padding in terminal ([b08c682](https://github.com/reymooy27/infinite/commit/b08c682ae06f30ba29db86e971efde8567114367))
* **mobile:** scroll alternate-screen terminal with drag ([106d21c](https://github.com/reymooy27/infinite/commit/106d21c4e26f97aae7698f32501b1f6bdf6ccea6))
* **mobile:** stop drawer stealing horizontal scrolls ([c3f5476](https://github.com/reymooy27/infinite/commit/c3f5476a224b77885dee1824b7fd644f40c2f756))
* **opencode:** adapt proxy to v2 HTTP API ([24f432f](https://github.com/reymooy27/infinite/commit/24f432f08dd7147f65343fa8466066d3e1343609))
* **opencode:** adapt proxy to v2 HTTP API ([cc5be18](https://github.com/reymooy27/infinite/commit/cc5be184069dbb15ee81733474d92e33da720855))

## [1.31.0](https://github.com/reymooy27/infinite/compare/infinite-v1.30.0...infinite-v1.31.0) (2026-12-27)


### Features

* **harness:** add Antigravity, Oh My Pi, DeepSeek ([#131](https://github.com/reymooy27/infinite/issues/131)) ([8dc7b34](https://github.com/reymooy27/infinite/commit/8dc7b3486efc48870366382931ec07df1b3fd3ab))
* **mobile:** add tasks and session parity ([6c4dadf](https://github.com/reymooy27/infinite/commit/6c4dadfa9890fd027ff20632b40835b45144e20e))
* **mobile:** add tasks and session parity ([09b1914](https://github.com/reymooy27/infinite/commit/09b19149bbffa3ae103ef4cebf0c7d1f82cac803))
* **sessions:** rename sessions across harnesses ([309720f](https://github.com/reymooy27/infinite/commit/309720f776a4837d111f3b2941f99b2c7226cb17))
* **sessions:** rename sessions across harnesses ([cc98a3c](https://github.com/reymooy27/infinite/commit/cc98a3cfe67f2a61d103f113f8771b87e4100c53))


### Bug Fixes

* **mobile:** restore terminal scroll and bar swipes ([#133](https://github.com/reymooy27/infinite/issues/133)) ([e4536c9](https://github.com/reymooy27/infinite/commit/e4536c991ff2b99894b573d9dc59608794587529))
* **terminal:** scroll alt-screen on mobile swipe ([#132](https://github.com/reymooy27/infinite/issues/132)) ([6a006c4](https://github.com/reymooy27/infinite/commit/6a006c4131ccd3770d4c3c23459acc8bbbb4e375))

## [1.30.0](https://github.com/reymooy27/infinite/compare/infinite-v1.29.0...infinite-v1.30.0) (2026-12-24)


### Features

* **git:** auto-refresh and open PR list ([d863973](https://github.com/reymooy27/infinite/commit/d86397317272fcb43242c575818d228521ed635f))
* **settings:** terminal background color ([71736d3](https://github.com/reymooy27/infinite/commit/71736d39dd1a9a485382fc6c342d947f78063c65))
* **terminal:** add custom quickbar shortcuts ([47902ca](https://github.com/reymooy27/infinite/commit/47902cac9fda2831b56ae7febe66f6a247a8cd71))
* **terminal:** wire voice-to-command translation ([db34d61](https://github.com/reymooy27/infinite/commit/db34d61f6d6e1af0f9a96376388db517df5809e8))
* **voice:** add local voice-to-command model ([686f083](https://github.com/reymooy27/infinite/commit/686f083bc154af494df8c38617b1553f52050b99))
* **voice:** swap to 1.5B command model ([88025db](https://github.com/reymooy27/infinite/commit/88025db65b9725ac86f188d9379ddd86b99441f7))


### Bug Fixes

* **chat:** restore scroll when closing changes ([5ce9caf](https://github.com/reymooy27/infinite/commit/5ce9cafa6a2ad7965f4277dfb5c33fb963364fbe))
* **git:** always show branch merge button ([3d8b8af](https://github.com/reymooy27/infinite/commit/3d8b8afc10b176f0c98ba1729bde36797c096170))
* **settings:** move push notifications to main settings ([fa008e9](https://github.com/reymooy27/infinite/commit/fa008e9082e7e09d93d29ad196d39f18a071d6f8))
* **settings:** remove duplicate usage source ([b49842b](https://github.com/reymooy27/infinite/commit/b49842b302b97913f43e812367dacf7eec3e22a8))
* **terminal:** remove fullscreen on click ([4e3b113](https://github.com/reymooy27/infinite/commit/4e3b113dcda5f88ed1ef95b989d64299f401fc5a))
* **terminal:** remove mobile image upload shortcut ([ce22915](https://github.com/reymooy27/infinite/commit/ce22915485ae63f1f6bea3581c6f66395a077ac0))
* **terminal:** remove mobile page buttons and scrollbar ([7d06715](https://github.com/reymooy27/infinite/commit/7d06715632766b011af799436cc9ff51bc3a26ad))
* **terminal:** remove quickbar right margin ([8e56514](https://github.com/reymooy27/infinite/commit/8e565148f7f9f791ee7666141d7e10525189bcc6))
* **terminal:** use full width without scrollbar gutter ([841065e](https://github.com/reymooy27/infinite/commit/841065e314ffd3ec4f3d7958de3656cd1d10fcaf))
* **transfer:** make folder lists taller ([56d2ada](https://github.com/reymooy27/infinite/commit/56d2ada697e6c1259b3d585d4aa492640d98361f))
* **ui:** center settings and tool modals ([84ef6ad](https://github.com/reymooy27/infinite/commit/84ef6adb02c4e7b0ccfa71bef57316e042affaca))
* **ui:** match chat copy button text size ([b0664fa](https://github.com/reymooy27/infinite/commit/b0664fa252672e28190222e183930d72e826ce18))
* **ui:** move refresh into terminal header ([9b21e45](https://github.com/reymooy27/infinite/commit/9b21e4526e5ee8c13eac17daa89360d49bdc084b))
* **ui:** move terminal controls into panel ([29faa70](https://github.com/reymooy27/infinite/commit/29faa709cceac29b23016c869e26a6539187d32b))
* **ui:** remove menu page and restore settings back ([625e066](https://github.com/reymooy27/infinite/commit/625e066063123c3863e5e14c224fe0fc007090c8))
* **ui:** show chat copy button at bottom ([7f23be3](https://github.com/reymooy27/infinite/commit/7f23be3020903144aa6efc857d1bfbae8131a62f))
* **ui:** show chat copy button at bottom ([e5f690f](https://github.com/reymooy27/infinite/commit/e5f690f88e272bbea37c3e23bd4bbb2548f1e59b))
* **voice:** improve terminal command accuracy ([48dda57](https://github.com/reymooy27/infinite/commit/48dda577e674aaa7202369f7504d09f8f3beec45))
* **voice:** preview command before running ([292442d](https://github.com/reymooy27/infinite/commit/292442d869421509d9510831cd9405d48a000e91))
* **voice:** show translated command in overlay ([b3d7996](https://github.com/reymooy27/infinite/commit/b3d79961ff71628a5e17e7d72590064aae77bf4b))
* **voice:** transcribe terminal voice in English ([9dcaa23](https://github.com/reymooy27/infinite/commit/9dcaa238beae4edf89126986dc53177af4ca4b7a))


### Performance Improvements

* **docker:** cache llama build independently ([8a0366f](https://github.com/reymooy27/infinite/commit/8a0366fff71eaccbdad312e0f87fd627a7a41410))
* **ui:** drop modal backdrop blur ([307b354](https://github.com/reymooy27/infinite/commit/307b354ee16d30ec0c819f73b89a062acae5f20f))


### Reverts

* **voice:** remove terminal voice command ([5e8a63a](https://github.com/reymooy27/infinite/commit/5e8a63acda4a4b30e4a09dc19e10bb052c2d2891))

## [1.29.0](https://github.com/reymooy27/infinite/compare/infinite-v1.28.0...infinite-v1.29.0) (2026-12-24)


### Features

* **setup:** add setup and doctor commands ([d0da0a3](https://github.com/reymooy27/infinite/commit/d0da0a3d82b1a55e9da39c334f32ffcb13c824b3))
* **tasks:** support worktrees on SSH hosts ([e2fb9b1](https://github.com/reymooy27/infinite/commit/e2fb9b18ee1881416e1200fa2437092a61b6baa1))
* **tasks:** support worktrees on SSH hosts ([98ded2c](https://github.com/reymooy27/infinite/commit/98ded2c74cd2cea3db6d50129da1ed0f554902b7))
* **voice:** add desktop voice shortcut ([85966d0](https://github.com/reymooy27/infinite/commit/85966d0cbbe5dc40e15c657142e407ce79e525d1))
* **voice:** inline voice input without modal ([ff57706](https://github.com/reymooy27/infinite/commit/ff5770610f647aada0ff98f71920d0a345502854))
* **voice:** send button stops and submits voice ([b490c10](https://github.com/reymooy27/infinite/commit/b490c108230d6aee7cb6a4974e7feea92892b286))
* **voice:** show partial transcript inside input ([08d427e](https://github.com/reymooy27/infinite/commit/08d427ea18afb5de83e5daec6b0273af65b22ad5))
* **voice:** stream partial transcript with overlap ([eb20c41](https://github.com/reymooy27/infinite/commit/eb20c419583c17a2b11d32e8ecefdc44eb697dcc))
* **voice:** use Indonesian whisper model ([b013428](https://github.com/reymooy27/infinite/commit/b0134280d34ba22f56c67448689a80603a502905))
* **voice:** use Indonesian whisper model ([25f25c4](https://github.com/reymooy27/infinite/commit/25f25c4884a968bb0e1df547a7ce5ab071cb79a5))
* **voice:** use keyboard coding dictionary ([87ef48e](https://github.com/reymooy27/infinite/commit/87ef48e60ebffd2396238e3b17cd179a0e442301))


### Bug Fixes

* **tasks:** allocate remote port on SSH host ([4ce157c](https://github.com/reymooy27/infinite/commit/4ce157cd4141bb970caeb42d816e4526d0ec4a4d))
* **voice:** download model at start, gate voice UI ([c9377f3](https://github.com/reymooy27/infinite/commit/c9377f37845e9014d4d36a6632421cea2f7c52b1))
* **voice:** preserve first word and speed mic start ([81fe24f](https://github.com/reymooy27/infinite/commit/81fe24ff2e45cc0e6c188bb0afdbda31ab87bbfe))
* **voice:** stop dropping speech, trim silence ([e5341f6](https://github.com/reymooy27/infinite/commit/e5341f6673b69b2b16b18f5adc673cee74294718))


### Performance Improvements

* **voice:** stop reloading model per segment ([accb172](https://github.com/reymooy27/infinite/commit/accb172bfb78ff3f1d0bd6e07e1804d1fc86a996))

## [1.28.0](https://github.com/reymooy27/infinite/compare/infinite-v1.27.0...infinite-v1.28.0) (2026-12-23)


### Features

* **chat:** collapse activity into one live line ([#120](https://github.com/reymooy27/infinite/issues/120)) ([f15aef9](https://github.com/reymooy27/infinite/commit/f15aef91d1d1eb58e7446073cdd2b2d632b6e27d))


### Bug Fixes

* **mobile:** speed up chat and fix blank sessions ([#121](https://github.com/reymooy27/infinite/issues/121)) ([20a8417](https://github.com/reymooy27/infinite/commit/20a8417077376f70528ced71a06dda82ca886b26))
* **mobile:** use project connection for local scopes ([#118](https://github.com/reymooy27/infinite/issues/118)) ([0e7ff6b](https://github.com/reymooy27/infinite/commit/0e7ff6bcd20dcd1e8425d56d048d92ba8e510be0))

## [1.27.0](https://github.com/reymooy27/infinite/compare/infinite-v1.26.0...infinite-v1.27.0) (2026-12-22)


### Features

* **harness:** add server harness registry ([#114](https://github.com/reymooy27/infinite/issues/114)) ([b60d4c7](https://github.com/reymooy27/infinite/commit/b60d4c7afba824ec53340e1bcafa4c113fce2d2d))

## [1.26.0](https://github.com/reymooy27/infinite/compare/infinite-v1.25.0...infinite-v1.26.0) (2026-12-22)


### Features

* **mobile:** polish agent and terminal UI ([#109](https://github.com/reymooy27/infinite/issues/109)) ([31a4700](https://github.com/reymooy27/infinite/commit/31a4700463c3749834908248786c04f5523313e1))
* **tasks:** isolate agent work in per-task worktrees ([#112](https://github.com/reymooy27/infinite/issues/112)) ([147a0e7](https://github.com/reymooy27/infinite/commit/147a0e7bdbb060602a1a7379525ecc863729c592))


### Bug Fixes

* **server:** allow same-host CORS and WS origins ([#110](https://github.com/reymooy27/infinite/issues/110)) ([f9e3e02](https://github.com/reymooy27/infinite/commit/f9e3e024db87f99e3e47dc22be143f23ba93bf70))

## [1.25.0](https://github.com/reymooy27/infinite/compare/infinite-v1.24.0...infinite-v1.25.0) (2026-12-21)


### Features

* **mobile:** browse upload destination ([#104](https://github.com/reymooy27/infinite/issues/104)) ([12d6869](https://github.com/reymooy27/infinite/commit/12d68699243b16b44273b524fa2d034170bcd666))


### Bug Fixes

* **mobile:** move terminal key bar below ([#106](https://github.com/reymooy27/infinite/issues/106)) ([7675ce5](https://github.com/reymooy27/infinite/commit/7675ce59d405a87117ac662d68a434a12856fd86))
* **mobile:** stop voice cancel on app pause ([#105](https://github.com/reymooy27/infinite/issues/105)) ([5bafb6a](https://github.com/reymooy27/infinite/commit/5bafb6ac30920edae83e0a1cb3543a2d11c897d5))
* resolve audit security and runtime bugs ([#107](https://github.com/reymooy27/infinite/issues/107)) ([386cd6f](https://github.com/reymooy27/infinite/commit/386cd6fc907d826f3a675febd39614e87ae78b65))

## [1.24.0](https://github.com/reymooy27/infinite/compare/infinite-v1.23.1...infinite-v1.24.0) (2026-12-21)


### Features

* add clickable terminal command suggestions panel ([12e4baf](https://github.com/reymooy27/infinite/commit/12e4bafc2f4cce647c6eaaef015ee81d38f04954))
* **mobile:** add 9router usage panel ([19828d1](https://github.com/reymooy27/infinite/commit/19828d1f1c6baf7115002862bfd3229a47a45caa))
* **mobile:** batch web parity features ([576d31a](https://github.com/reymooy27/infinite/commit/576d31ae3bd2a997a237982aa455150b82363917))
* **mobile:** edit connections and projects ([7c192b1](https://github.com/reymooy27/infinite/commit/7c192b173d140326f3e8abc411621ae6f3ce9baf))
* **mobile:** list all threads in sidebar ([186c311](https://github.com/reymooy27/infinite/commit/186c3110ecfd6dd13f3c04ffaebfcb9cfb51a7cd))
* **mobile:** pin sidebar session search ([7b03314](https://github.com/reymooy27/infinite/commit/7b03314929685dc1fd0b2707bcc031d754594ddf))
* **mobile:** restore thread checkpoints ([3ad73ae](https://github.com/reymooy27/infinite/commit/3ad73ae6a4a1c868356b07a9b5b3adf1d3f84f35))
* **mobile:** terminal shortcut key bar ([ed6edb9](https://github.com/reymooy27/infinite/commit/ed6edb9e58b92c2c4a2f44f8820f4df650e856dc))
* paginate and pin sidebar sessions ([199951a](https://github.com/reymooy27/infinite/commit/199951a316df4ed75558d57877172e88698396f4))
* paginate sidebar sessions ([8c99cde](https://github.com/reymooy27/infinite/commit/8c99cde868e8896d9d0051838b4fcc787428a14a))
* terminal ghost text and clickable suggestions ([5757d9b](https://github.com/reymooy27/infinite/commit/5757d9b6d6f0a557adcc5af2f714085011b3db93))


### Bug Fixes

* **mobile:** constrain terminal key bar height ([7789375](https://github.com/reymooy27/infinite/commit/778937536f7719262ae28d527110ff516e9af656))
* **mobile:** constrain terminal key bar height ([698ed6d](https://github.com/reymooy27/infinite/commit/698ed6d0a97ff980a1dc7b272e09aad4fd89f530))
* pin terminal ghost text to cursor ([96693e6](https://github.com/reymooy27/infinite/commit/96693e63855b3d5db4823a511640cb11f12fb06f))
* prefer multi-word ghost completion ([f3a8def](https://github.com/reymooy27/infinite/commit/f3a8def1186ab23651a09e985ef9dfd7712a901e))
* track all terminal input and add long command suggestions ([889657e](https://github.com/reymooy27/infinite/commit/889657e2d4453c2b788296caa57c129b2f24d3ea))

## [1.23.1](https://github.com/reymooy27/infinite/compare/infinite-v1.23.0...infinite-v1.23.1) (2026-12-20)


### Bug Fixes

* **agent:** isolate streamed events per thread ([7912ba8](https://github.com/reymooy27/infinite/commit/7912ba841fd58f81d91e91365bfa4ef1b1360f77))

## [1.23.0](https://github.com/reymooy27/infinite/compare/infinite-v1.22.0...infinite-v1.23.0) (2026-12-20)


### Features

* **harness:** add acp transport prototype ([c60ad0e](https://github.com/reymooy27/infinite/commit/c60ad0e9224ffa0ae8d09786fa1f2d9273882f7f))
* **harness:** add claude and codex adapters ([261f8bf](https://github.com/reymooy27/infinite/commit/261f8bf51a9aadbaa920fe207413a57dacd751fa))
* **harness:** answer claude questions via run ([8f44ea9](https://github.com/reymooy27/infinite/commit/8f44ea9a9733e898b3919f90b0d5e94f52763b45))
* **harness:** bypass permissions in build mode ([2bc1beb](https://github.com/reymooy27/infinite/commit/2bc1beb93d10a79f82e05ef7d09f9980fd7bb3e8))
* **harness:** bypass permissions in build mode and surface ACP questions ([0e65b14](https://github.com/reymooy27/infinite/commit/0e65b14ad748bf78b1dde36ee1ecc8be6b2cbbd3))
* **harness:** default to acp transport ([6335b50](https://github.com/reymooy27/infinite/commit/6335b50990d28ec5807c77b56c544535379b48cd))
* **threads:** add git checkpoints and restore ([335f6fc](https://github.com/reymooy27/infinite/commit/335f6fc7ed2eee58521c58ea4986a2b9dfc4e241))
* **threads:** durable runs and reconnect ([06951d6](https://github.com/reymooy27/infinite/commit/06951d651248c072aa3f53221b43a4a2d05addda))
* **threads:** lazy-create and cleanup empty ([693940b](https://github.com/reymooy27/infinite/commit/693940b84654691f558745ff3420230fd7bd031b))


### Bug Fixes

* **agent:** start fresh on harness switch ([a27a621](https://github.com/reymooy27/infinite/commit/a27a62107d1f33b32545764a8886d2e9d2851983))
* **claude:** end turn and request permissions ([ee810f2](https://github.com/reymooy27/infinite/commit/ee810f22b05f82af7954f907310290fb846fee29))
* **claude:** queue permissions and ping hostd ([1d12602](https://github.com/reymooy27/infinite/commit/1d12602905d1a799a2b15da9c6d62381943411a6))
* **claude:** tidy tool results and approve permissions ([3da5263](https://github.com/reymooy27/infinite/commit/3da52634b03844bdcc64b78da70ea986345f997a))
* **docker:** install git for checkpoints ([ab6f20b](https://github.com/reymooy27/infinite/commit/ab6f20bfdd0e552ef5288244b4471573f17ba17c))
* **docker:** trust mounted project repos for git ([6aeaa4c](https://github.com/reymooy27/infinite/commit/6aeaa4cceeef574848e6618d2fcd91fdda84b83f))
* **harness:** surface AskUserQuestion over ACP ([3a67cd3](https://github.com/reymooy27/infinite/commit/3a67cd33d32e38cd45c20e18bfdde65bb6d0561d))

## [1.22.0](https://github.com/reymooy27/infinite/compare/infinite-v1.21.0...infinite-v1.22.0) (2026-12-19)


### Features

* **sidebar:** add session and project search ([3f43d66](https://github.com/reymooy27/infinite/commit/3f43d661c337ab793b36e3daa3bfb991d8609b70))
* **sidebar:** add session and project search ([872badc](https://github.com/reymooy27/infinite/commit/872badc4dffdb964769a98fc53ad82d21565b86e))

## [1.21.0](https://github.com/reymooy27/infinite/compare/infinite-v1.20.0...infinite-v1.21.0) (2026-12-19)


### Features

* cross-platform Windows SSH host support ([cf93724](https://github.com/reymooy27/infinite/commit/cf9372453f2bc6b3f3cee50aadc1489c2f7940ff))
* **mobile:** local whisper voice input ([696f7c7](https://github.com/reymooy27/infinite/commit/696f7c719c13931222a856e10474a11992b1afd0))
* **voice:** local whisper.cpp streaming input ([e3829f5](https://github.com/reymooy27/infinite/commit/e3829f58c739297b31e4c1c0e6e7d105b773294d))
* **voice:** local whisper.cpp streaming input ([6b49939](https://github.com/reymooy27/infinite/commit/6b499390de84595ab60672329e261c197ff400d8))
* **voice:** switch to whisper small-q5_1 model ([03488cc](https://github.com/reymooy27/infinite/commit/03488cc9a54fda24b78dc6d21bbc1e56a6d629a4))


### Bug Fixes

* **mobile:** paint sent message before agent boot ([a49ea9b](https://github.com/reymooy27/infinite/commit/a49ea9b7edf933b359884928ded95eca3b9cbee4))
* **mobile:** show skills for claude and codex ([1b70d59](https://github.com/reymooy27/infinite/commit/1b70d591a1dc4f6d9cac3cb5b9f406c7c40beee9))
* **mobile:** sidebar groups, monitor server picker ([bac51ed](https://github.com/reymooy27/infinite/commit/bac51ed6b577b3cac65126dc80098c45fa04a7d9))
* **mobile:** wrap long unbroken chat text ([52bbf27](https://github.com/reymooy27/infinite/commit/52bbf2775649b2a4dcceb009f52e405a1bd7c90d))
* **voice:** improve final transcription accuracy ([032a6b3](https://github.com/reymooy27/infinite/commit/032a6b315659141c280e8ce23efcec330eccca66))
* **web,mobile:** drop duplicate pending chat bubble ([80aa8f8](https://github.com/reymooy27/infinite/commit/80aa8f8910e5257c5d86a5725a1e3ae88bb3dead))
* **web,mobile:** drop duplicate pending chat bubble ([24ce545](https://github.com/reymooy27/infinite/commit/24ce5455bd74df8de39e80435a4345e2dcb23739))
* **web,mobile:** show skills when agent is down ([a338f56](https://github.com/reymooy27/infinite/commit/a338f561d4bdb4934a5852d4856b907fa3e5f9b6))
* **web:** paint sent message before agent boot ([4827df8](https://github.com/reymooy27/infinite/commit/4827df81c10b874e03ac8c37c7f51d46cfc9d9c5))


### Performance Improvements

* **voice:** faster tentative decoding ([b8bdef7](https://github.com/reymooy27/infinite/commit/b8bdef751afd5540b890e0f003018614c32ca2ca))

## [1.20.0](https://github.com/reymooy27/infinite/compare/infinite-v1.19.0...infinite-v1.20.0) (2026-12-16)


### Features

* **agent:** defer harness switch to next message ([aff5772](https://github.com/reymooy27/infinite/commit/aff577283248aa0affb03063e5e14f9d523927ab))
* **agent:** enable file attachments for claude/codex ([2a5c86b](https://github.com/reymooy27/infinite/commit/2a5c86b708fcb94ce174533e4376e9a097fc1c26))
* **agent:** persist selected harness across reloads ([7fd132b](https://github.com/reymooy27/infinite/commit/7fd132b442484950ecfc44287ff329500ac88709))
* **agent:** unify harness UI, import claude/codex sessions ([319b6cd](https://github.com/reymooy27/infinite/commit/319b6cdd1900db881e39cafa28171f252c1f060e))
* **claude:** manual compaction via /compact ([3adfa8c](https://github.com/reymooy27/infinite/commit/3adfa8c58ab41fdb3587f3641f099bab604b6c0f))
* **claude:** native permission prompts via stream-json ([8266c45](https://github.com/reymooy27/infinite/commit/8266c451d12ecb1dafe511c99352dd6623171b3a))
* keep chat usable while opencode is stopped ([74fa737](https://github.com/reymooy27/infinite/commit/74fa737126edbd488cff5182ddd0512069e2c828))
* **mobile:** harness chat parity with web ([051e689](https://github.com/reymooy27/infinite/commit/051e689a97259e8727151488635059b686fb97aa))
* **mobile:** parity with web harness chat ([a97744b](https://github.com/reymooy27/infinite/commit/a97744bc29de74116b1b3125994e17352743b064))
* **mobile:** wire session history search ([3c4ef3c](https://github.com/reymooy27/infinite/commit/3c4ef3c52be4d261599cd3c5a8d19a29884f0517))
* **prefs:** persist UI state in database for cross-device sync ([6331238](https://github.com/reymooy27/infinite/commit/6331238cf5e92f4997b96a21e1cadbe7b8d39142))
* **prefs:** sync UI state across devices via database ([cbabb5d](https://github.com/reymooy27/infinite/commit/cbabb5d6c911d9f23e2c348ffff945585b55fb16))
* unify agent threads across harnesses ([b9bd285](https://github.com/reymooy27/infinite/commit/b9bd285f2990b70ba8e6b69c5077d4ba8e4cb7ac))
* unify agent threads across harnesses ([85e9ef8](https://github.com/reymooy27/infinite/commit/85e9ef86ce97059ea735139bf0a44080acbe7917))


### Bug Fixes

* **chat:** always follow new output on web ([f7b0285](https://github.com/reymooy27/infinite/commit/f7b028515bfb4d694aa14724aa33707ce32806f2))
* **claude:** keep SSE stream live with heartbeat ([cdf0d8d](https://github.com/reymooy27/infinite/commit/cdf0d8d8d1b166e3738c55070ac01d72e84ebb83))
* **codex:** use resume subcommand and --sandbox flag ([545a4ec](https://github.com/reymooy27/infinite/commit/545a4ec5d032f3b63a6c0c825c862522073aa800))
* resume last session when opencode is stopped ([b0155ce](https://github.com/reymooy27/infinite/commit/b0155cedd3e181b035de4a0ec00f167aa9c447b8))
* **threads:** serialize runs and seq allocation ([949ddc9](https://github.com/reymooy27/infinite/commit/949ddc98ff8704b0e7e08bd686fd9b819c5e0510))


### Performance Improvements

* cache session summaries and throttle thread import ([5e542d1](https://github.com/reymooy27/infinite/commit/5e542d19b1246cc0e193e28c1d98c231b891f7ba))
* **sidebar:** cache project icons and sessions, parallelize fetches ([66f24af](https://github.com/reymooy27/infinite/commit/66f24af44e890f6013589161b70ca8c62d1d7527))


### Reverts

* drop redundant Start OpenCode button ([963cff1](https://github.com/reymooy27/infinite/commit/963cff1ea39896c832b976d69927b37692dfceed))

## [1.19.0](https://github.com/reymooy27/infinite/compare/infinite-v1.18.0...infinite-v1.19.0) (2026-12-12)


### Features

* **harness:** run claude/codex via host daemon ([#76](https://github.com/reymooy27/infinite/issues/76)) ([953e735](https://github.com/reymooy27/infinite/commit/953e735a10336ccbf0877e2103e7d64f31f7d632))
* **projects:** per-project icons (web + mobile) ([#75](https://github.com/reymooy27/infinite/issues/75)) ([217ae82](https://github.com/reymooy27/infinite/commit/217ae82af8e6a5cd2eab238e6d1bd2e8b945fdfe))

## [1.18.0](https://github.com/reymooy27/infinite/compare/infinite-v1.17.0...infinite-v1.18.0) (2026-12-11)


### Features

* add multi-harness agent support ([#72](https://github.com/reymooy27/infinite/issues/72)) ([6c3bdda](https://github.com/reymooy27/infinite/commit/6c3bdda7f01eeb3a78ef0338b8ee27e335fc340f))
* **mobile:** multi-harness agent chat ([#73](https://github.com/reymooy27/infinite/issues/73)) ([3ab301f](https://github.com/reymooy27/infinite/commit/3ab301f8b0025790a068044c5bbb5e29639282c6))
* **opencode:** history without a running serve ([#71](https://github.com/reymooy27/infinite/issues/71)) ([29bd039](https://github.com/reymooy27/infinite/commit/29bd039aade671c71cb16236a9204b3b04601d41))

## [1.17.0](https://github.com/reymooy27/infinite/compare/infinite-v1.16.0...infinite-v1.17.0) (2026-12-10)


### Features

* **focus:** resizable agent split pane ([#66](https://github.com/reymooy27/infinite/issues/66)) ([00074c5](https://github.com/reymooy27/infinite/commit/00074c5a64c81882eea4cf49c6e84dd678d1fbf7))
* **git:** accent PR buttons, show open PR count ([#69](https://github.com/reymooy27/infinite/issues/69)) ([4991148](https://github.com/reymooy27/infinite/commit/4991148ec0b9cede51ec096e1afe010243864190))
* **opencode:** compact status + context meter ([#67](https://github.com/reymooy27/infinite/issues/67)) ([7dcb644](https://github.com/reymooy27/infinite/commit/7dcb64483ba54975941f02b0617f3df1bf669abc))
* **sidebar:** single running/latest session cards (web + mobile) ([#68](https://github.com/reymooy27/infinite/issues/68)) ([d69634e](https://github.com/reymooy27/infinite/commit/d69634e6083dd29253d776624af1bc29ee681b13))

## [1.16.0](https://github.com/reymooy27/infinite/compare/infinite-v1.15.1...infinite-v1.16.0) (2026-12-08)


### Features

* **mobile:** add SFTP file upload/download screen ([cc80d10](https://github.com/reymooy27/infinite/commit/cc80d10262803d994244ce934e014400be22b495))
* **mobile:** back nav, compact sidebar/projects, server folder picker ([#63](https://github.com/reymooy27/infinite/issues/63)) ([f203e6f](https://github.com/reymooy27/infinite/commit/f203e6f164df649c3d6913873a9b7152bc8cd36c))
* **mobile:** lazy-create session on first send ([#65](https://github.com/reymooy27/infinite/issues/65)) ([c7ceb67](https://github.com/reymooy27/infinite/commit/c7ceb67ef0b09ead8304814a06af138105786bc6))
* **mobile:** swipe drawer from anywhere ([#64](https://github.com/reymooy27/infinite/issues/64)) ([c83453d](https://github.com/reymooy27/infinite/commit/c83453d43e569632ca545fa899186fb827caa142))
* **opencode:** reclaim idle serve processes ([4f77df1](https://github.com/reymooy27/infinite/commit/4f77df129851732b8eb8c85b326a1dceb90a6b63))


### Bug Fixes

* **server:** use prisma migrate deploy on start ([#61](https://github.com/reymooy27/infinite/issues/61)) ([c7c2dce](https://github.com/reymooy27/infinite/commit/c7c2dce748759d6458ccabd85d3bbc265d1c3d4e))
* **settings:** destructure transfer props in SettingsPanel ([#62](https://github.com/reymooy27/infinite/issues/62)) ([44932d5](https://github.com/reymooy27/infinite/commit/44932d5ceaa225dfb4d22746f6ec7a526d0399dc))

## [1.15.1](https://github.com/reymooy27/infinite/compare/infinite-v1.15.0...infinite-v1.15.1) (2026-12-08)


### Bug Fixes

* **mobile:** commit details as scrollable sheet ([0017752](https://github.com/reymooy27/infinite/commit/00177524fa61dc107dd23c2899752e6476333fb9))
* **mobile:** commit details as scrollable sheet ([74c5de7](https://github.com/reymooy27/infinite/commit/74c5de70234da29bc3c7d11cc381a2f8e85ccb8c))

## [1.15.0](https://github.com/reymooy27/infinite/compare/infinite-v1.14.0...infinite-v1.15.0) (2026-12-07)


### Features

* cross-project notifications + sidebar flags ([9b0c30c](https://github.com/reymooy27/infinite/commit/9b0c30c20dcebcc0610600ae5a8d4badbf09d967))
* cross-project notifications + sidebar flags ([ba59803](https://github.com/reymooy27/infinite/commit/ba59803366cf3fae2cbb8d2fca8ee083f86c933c))
* **mobile:** file-count badge on changes icon ([d49c040](https://github.com/reymooy27/infinite/commit/d49c04076020f65b317d06e37802a13b3e494a92))
* **mobile:** file-count badge on changes icon ([a8c0a85](https://github.com/reymooy27/infinite/commit/a8c0a85f3526088ad65529e40e8a68639d5cd05d))
* **mobile:** session open + empty project states ([0ac7e63](https://github.com/reymooy27/infinite/commit/0ac7e630704a2fc794bc4140b76512974226cdf1))
* **mobile:** session open + empty project states ([399df8e](https://github.com/reymooy27/infinite/commit/399df8efcf9980881072e36212f24946df43b804))
* **mobile:** tap notification opens its session ([790d244](https://github.com/reymooy27/infinite/commit/790d244bef27989c277c173ddfc8325268d7ea7d))


### Bug Fixes

* **mobile:** render tables and clickable links ([3832f9c](https://github.com/reymooy27/infinite/commit/3832f9cc84ac3b396f5669ace532f5a0ea4a0f4f))
* **mobile:** render tables and clickable links ([7e93fd4](https://github.com/reymooy27/infinite/commit/7e93fd406a83a325ae8405bab140b9af9b0c5f4a))

## [1.14.0](https://github.com/reymooy27/infinite/compare/infinite-v1.13.0...infinite-v1.14.0) (2026-12-06)


### Features

* **agent:** persist elapsed and show turn total ([354fac7](https://github.com/reymooy27/infinite/commit/354fac71b932221183a1950125ba97173f352d66))
* **agent:** persist elapsed and show turn total ([41eb177](https://github.com/reymooy27/infinite/commit/41eb177769f5048ba3eaafd74474aa2991a7da65))
* **mobile:** drawer sidebar + compact header ([d5c7156](https://github.com/reymooy27/infinite/commit/d5c71563cf0dafa6cb4b1a8fce7d6814307b7b00))
* **mobile:** drawer sidebar + compact header ([c368639](https://github.com/reymooy27/infinite/commit/c368639e503d8b88e3f1f4dca6d2498080040e9d))


### Bug Fixes

* **agent:** anchor elapsed to the user prompt ([cdb5de3](https://github.com/reymooy27/infinite/commit/cdb5de377077afcf6772eb4c90117e840219a3d3))
* **agent:** persist model selection ([437ef8f](https://github.com/reymooy27/infinite/commit/437ef8fba4cfbf9a06d3b1cb882940b774057814))
* **agent:** persist model selection ([9e876f0](https://github.com/reymooy27/infinite/commit/9e876f03cc68e972e4f8ed17858a88d362bb6d60))

## [1.13.0](https://github.com/reymooy27/infinite/compare/infinite-v1.12.0...infinite-v1.13.0) (2026-12-05)


### Features

* **git:** add GitHub pull request view and merge ([f3267ba](https://github.com/reymooy27/infinite/commit/f3267bacc2c652863f93a3b9cc2cbeaf2c83dc7e))
* **git:** add GitHub pull request view and merge ([c8b9122](https://github.com/reymooy27/infinite/commit/c8b91220e89628c39f4e7ae1baf7215ff49ff8ff))
* **mobile:** add app icon and splash screen ([b782c82](https://github.com/reymooy27/infinite/commit/b782c82391c86cafe3b16993047a0970e57947c5))
* **mobile:** add app icon and splash screen ([8710a75](https://github.com/reymooy27/infinite/commit/8710a75902e578df0a2dd2a3ee7c5bf58c2134a7))


### Bug Fixes

* **mobile:** inline opencode question bar ([dd3076d](https://github.com/reymooy27/infinite/commit/dd3076d1db90e2075bc17be0d0f7b3c2b11bbc63))
* **mobile:** inline opencode question bar ([b775660](https://github.com/reymooy27/infinite/commit/b775660af8fff3fb2aef82c2ad705ea7f69025ba))
* **opencode:** reach host daemon from Docker ([39a37b5](https://github.com/reymooy27/infinite/commit/39a37b5d1d6376a969bea4784aaab717b3b4978f))
* **opencode:** reach host daemon from Docker ([2133ef7](https://github.com/reymooy27/infinite/commit/2133ef7c446d8f79b1ff01aa4ce1bdc20210d9ee))

## [1.12.0](https://github.com/reymooy27/infinite/compare/infinite-v1.11.0...infinite-v1.12.0) (2026-12-05)


### Features

* mobile sysmon/docker/VPN + opencode UX (integrate all) ([bd04a2a](https://github.com/reymooy27/infinite/commit/bd04a2acce4d04f1db7b861d210f52dce9d4da97))
* **mobile:** add agent/terminal refresh buttons ([04304d9](https://github.com/reymooy27/infinite/commit/04304d95431690a29b666e9719722adc971543f4))
* **mobile:** add agent/terminal refresh buttons ([99f908f](https://github.com/reymooy27/infinite/commit/99f908f0c2940176b617056493db2c37ea3d7099))
* **mobile:** merge mobile stack (sysmon, docker, vpn, notify, sidebar, refresh) ([e3a2a27](https://github.com/reymooy27/infinite/commit/e3a2a27e8185cd723f45750ded7be9f61d76eac1))
* **mobile:** richer agent notifications ([4687c78](https://github.com/reymooy27/infinite/commit/4687c78faad0f3f5ea167ff0dae97169f5686250))
* **mobile:** richer agent notifications ([41140de](https://github.com/reymooy27/infinite/commit/41140de7d5097bb7edddda849bb740aa6ccc0077))
* **mobile:** sidebar session loader, timer, order ([f622f6f](https://github.com/reymooy27/infinite/commit/f622f6f21464cdec310ea814d22bd057eeef5338))
* **mobile:** sidebar session loader, timer, order ([3ee9a45](https://github.com/reymooy27/infinite/commit/3ee9a45dac6989110e254073731451a207fe66da))
* **mobile:** sysmon, docker, vpn, build skill ([3c9d2aa](https://github.com/reymooy27/infinite/commit/3c9d2aa4da1fb75d40787680e404b75fbd2c6cc7))
* **mobile:** system monitor, docker manager, VPN & build-apk skill ([a2fe04f](https://github.com/reymooy27/infinite/commit/a2fe04f3104da2436048d4343148e934bd85851f))


### Bug Fixes

* **mobile:** dedupe headers, fix cpu meter overflow ([1bc5ef1](https://github.com/reymooy27/infinite/commit/1bc5ef1a0cf26ee7c9f89016c1b46d1d8bf0d2c8))
* **mobile:** scope agent busy state per session ([ab6f553](https://github.com/reymooy27/infinite/commit/ab6f55358d3954c930d610bab71a967a89159370))
* **mobile:** scope agent busy state per session ([9bb6e4a](https://github.com/reymooy27/infinite/commit/9bb6e4aa6ce2627e32c6ff75e80aaec1df541672))

## [1.11.0](https://github.com/reymooy27/infinite/compare/infinite-v1.10.2...infinite-v1.11.0) (2026-12-05)


### Features

* **mobile:** code editor and file manager ([4fa4c34](https://github.com/reymooy27/infinite/commit/4fa4c346b68ddc92d68fa3b69b35a172aabfc118))
* **mobile:** Infinite mobile app (focus mode) ([5c9c675](https://github.com/reymooy27/infinite/commit/5c9c675eae0667641b2c311cfec02ef905b37156))
* **mobile:** multi-tab terminal and copy buttons ([1081282](https://github.com/reymooy27/infinite/commit/108128256a958137630ac19bc5ceca5c18e721b9))
* **mobile:** opencode agent chat ([6e65a00](https://github.com/reymooy27/infinite/commit/6e65a00c71600e92eec4638020583a4c093b727d))
* **mobile:** persist code editor session ([5c77b07](https://github.com/reymooy27/infinite/commit/5c77b0792fc155c2d1f4cc7c6a8030e8ffdc2be4))
* **mobile:** projects list in sidebar, pin system section ([ff5d6a3](https://github.com/reymooy27/infinite/commit/ff5d6a373d1f0dfc194103f9f0881b259ca111af))
* **mobile:** settings for terminal/chat font and tmux ([cac4019](https://github.com/reymooy27/infinite/commit/cac4019003b2ee5e136148fea4aeaef4fee161ef))


### Bug Fixes

* **files:** normalize file paths from mobile clients ([8d8bac1](https://github.com/reymooy27/infinite/commit/8d8bac1bc0ab11e1a5fc548e52c28e015cb40dcb))
* **files:** normalize file paths from mobile clients ([6476e54](https://github.com/reymooy27/infinite/commit/6476e54d60effac691ff9b3aae0535062e64eae7))
* **mobile:** chat scroll pins to latest, reliable jump button ([d6a5605](https://github.com/reymooy27/infinite/commit/d6a560578ed4375a0cfc4c709e34a7318c54a5bb))
* **mobile:** code editor blank on Android ([4987f43](https://github.com/reymooy27/infinite/commit/4987f4311100e124e42689e4c05d04fa659afb4e))
* **mobile:** unify tokens, tap targets, a11y ([b5e90e4](https://github.com/reymooy27/infinite/commit/b5e90e46fe98055dc837274eca7e458814750be6))


### Performance Improvements

* **mobile:** isolate composer, memo messages, drop logger ([35f5d85](https://github.com/reymooy27/infinite/commit/35f5d85841bf0f8326693ee5b4293156aa64c23b))

## [1.10.2](https://github.com/reymooy27/infinite/compare/infinite-v1.10.1...infinite-v1.10.2) (2026-12-04)


### Bug Fixes

* **ci:** run semantic-pr action only on pull_request ([857862d](https://github.com/reymooy27/infinite/commit/857862d3c8e6190b609818a39ac2ef30104fa9db))
* **ci:** run semantic-pr action only on pull_request ([6a566ae](https://github.com/reymooy27/infinite/commit/6a566ae72e5fcc56a7557d4f4ca61d5d3b8863f6))

## [1.10.1](https://github.com/reymooy27/infinite/compare/infinite-v1.10.0...infinite-v1.10.1) (2026-12-04)


### Bug Fixes

* **master:** show delete session button on mobile ([a3e3e60](https://github.com/reymooy27/infinite/commit/a3e3e609d25f867a565abc525843059dec5ca9f3))
* **master:** show delete session button on mobile ([14576a9](https://github.com/reymooy27/infinite/commit/14576a98abba473e6911bd05f39a265287193913))

## [1.10.0](https://github.com/reymooy27/infinite/compare/infinite-v1.9.0...infinite-v1.10.0) (2026-12-04)


### Features

* **opencode:** file links, copy + scroll fixes ([62a341c](https://github.com/reymooy27/infinite/commit/62a341c537a36aed8ecb2b37310d2b7919a7f1c1))
* **opencode:** file links, editable-open, copy fix, scroll ([fab8ee5](https://github.com/reymooy27/infinite/commit/fab8ee5fe03f4c08bafc4779088ef6a22c4c4dd7))


### Bug Fixes

* **opencode:** resolve node at host daemon start ([32455ef](https://github.com/reymooy27/infinite/commit/32455ef2beb759336749686d04fca3e498dd6c35))
* **opencode:** resolve node at host daemon start ([88325dc](https://github.com/reymooy27/infinite/commit/88325dc23cffee1c9cb7b1e12b449c635f98f687))
* **opencode:** scroll button above input + plan ([5fd3bf7](https://github.com/reymooy27/infinite/commit/5fd3bf7438dc554f4cdb681635406cfe08350cfd))
* reset model selection on open code clear ([c992f0b](https://github.com/reymooy27/infinite/commit/c992f0bcbaf5242851453fb0074aecf2137fc573))
* reset model selection on open code clear ([413f36e](https://github.com/reymooy27/infinite/commit/413f36e2c9a6129428d5ce9d92da78e18d530d70))

## [1.9.0](https://github.com/reymooy27/infinite/compare/infinite-v1.8.0...infinite-v1.9.0) (2026-11-30)


### Features

* add docker release workflow ([028603a](https://github.com/reymooy27/infinite/commit/028603a7df7418897e4d2cdb6fc941d60d22c8b9))
* add docker release workflow ([cec8ce3](https://github.com/reymooy27/infinite/commit/cec8ce3d477517cee3534d3fff6f7f0119a29411))
* agent-first workspace with settings sidebar ([1afd054](https://github.com/reymooy27/infinite/commit/1afd05449f7964addd7457f1b52b9f78939291fe))
* **opencode:** bookmark and sort models ([70885e6](https://github.com/reymooy27/infinite/commit/70885e6dca8b0eaf35d9ee8311a96d12ce112f06))
* **opencode:** floating pill composer ([1e172d9](https://github.com/reymooy27/infinite/commit/1e172d9b5fdcf3c99083d22dee8e000c34a952cc))
* **opencode:** lazy start, inline model picker ([a9551aa](https://github.com/reymooy27/infinite/commit/a9551aa0c9e7ed11475fddc2b1ac8b71fc876750))
* sort git branches by date, widen panel, richer docker stats ([3310123](https://github.com/reymooy27/infinite/commit/331012392ade93c3a91daeacce7b2b4ef62ed10e))
* **sysmon:** cache stats per koneksi ([6c1969d](https://github.com/reymooy27/infinite/commit/6c1969dd68134bfac63e427632d47761b93c4727))
* **sysmon:** cache stats per koneksi ([3621488](https://github.com/reymooy27/infinite/commit/3621488bd7e5f2f3cf1a899ef9a6c591b1b2288e))
* **ui:** flat selectable agent stream ([012a6b5](https://github.com/reymooy27/infinite/commit/012a6b5abf9a61e52e3d72ad5dcb5aef2fe715d7))


### Bug Fixes

* **focus:** allow git/code panels without terminal ([645ff52](https://github.com/reymooy27/infinite/commit/645ff52c72a9386a0b88e616755176804e085b40))
* match docker stats by short container id ([cbf4d4f](https://github.com/reymooy27/infinite/commit/cbf4d4fe814abdf81d854b7e2abf7ee305dfe0b9))
* **opencode:** drop header, move sysmon to menu ([105f94c](https://github.com/reymooy27/infinite/commit/105f94c752cde5a97683816f838edc27907b6b0e))
* **opencode:** move Changes into session header ([e1e6c8f](https://github.com/reymooy27/infinite/commit/e1e6c8ff91319245fc0ced635e303510b4f0f9d1))
* **opencode:** show Changes in mobile session bar ([bd14d6a](https://github.com/reymooy27/infinite/commit/bd14d6acfa2f3cecb5c90059adaa9b06177b8966))
* **opencode:** start server when opening model picker ([f59b5d0](https://github.com/reymooy27/infinite/commit/f59b5d0cdff9df07aa15eaeaf53418fc6bd5fde5))
* **projects:** persist ssh connection for panels ([90e30f0](https://github.com/reymooy27/infinite/commit/90e30f0133b0f9da15f1e99adaf7bbbe8c6b6c53))

## [1.8.0](https://github.com/reymooy27/infinite/compare/infinite-v1.7.0...infinite-v1.8.0) (2026-11-05)


### Features

* clearer + opencode-aware notifications ([22388f8](https://github.com/reymooy27/infinite/commit/22388f850369c89f64f9c41a4d8066309a75cb59))
* **editor:** add vscode-style file tree actions ([0d5754a](https://github.com/reymooy27/infinite/commit/0d5754a857965f939fc97244c86eb1c3d8f10ed2))
* **editor:** close-file button + header diff toggle ([416bdda](https://github.com/reymooy27/infinite/commit/416bddaa93822d1644448e775ed45868097012ed))
* git panel busy feedback + expanded git actions, opencode copy messages ([347609d](https://github.com/reymooy27/infinite/commit/347609d48466e607e37057c3d2870eaa0c22aaa2))
* **git:** busy spinners for stage/commit/push/pull actions ([218f8ea](https://github.com/reymooy27/infinite/commit/218f8eaa47263bdc090da99ef3f058dcf83f0a4f))
* **git:** fetch, stash ops, merge, revert/cherry-pick, PR link, conflict resolve ([3a6494f](https://github.com/reymooy27/infinite/commit/3a6494f13f13beb4be2c5744161ad72c469b2014))
* **opencode:** copy button on chat messages ([7a10e41](https://github.com/reymooy27/infinite/commit/7a10e41f7b99358ff5272fc3dbb9fc5aa48de173))
* **opencode:** loaders, blank new-session state, default model ([fd37a89](https://github.com/reymooy27/infinite/commit/fd37a89a395e0e9d5d7d8131b3f12848eba5b584))
* **opencode:** session diff from message parts ([33dac23](https://github.com/reymooy27/infinite/commit/33dac2361b0ee73c39758209da7cbdea43bd9f9f))
* **opencode:** session file diff viewer ([9b3ec75](https://github.com/reymooy27/infinite/commit/9b3ec752b44abeedd71260915b169f45a038bdec))
* **sidebar:** full-height switcher with sessions and busy loaders ([3578265](https://github.com/reymooy27/infinite/commit/3578265aad35c8882af745790d8734521f73e466))


### Bug Fixes

* **editor:** ctrl+S saves stale content ([45c584c](https://github.com/reymooy27/infinite/commit/45c584c820c3442541f3d08bb55756f6ae10b701))
* **opencode:** copy silently no-ops on http (no clipboard api) ([3c8fe07](https://github.com/reymooy27/infinite/commit/3c8fe07b0e2da90fc588abd08d772a67365c73a9))
* **opencode:** per-session busy state on switch ([3070655](https://github.com/reymooy27/infinite/commit/30706559fffa55ba52b72e21f856126b255bfc40))
* **opencode:** show stopping state on stop button ([588812e](https://github.com/reymooy27/infinite/commit/588812ec37f964f0255e160cd062b37f1a003a6b))
* **opencode:** stop session on model error ([7cffd85](https://github.com/reymooy27/infinite/commit/7cffd854404a67a3e9b9def54f1e741cd20a880d))
* persist editor and git panel state on close ([b127fe5](https://github.com/reymooy27/infinite/commit/b127fe5035991da3019098e878475e5f6d94b7a6))
* **terminal:** bumpTerminal typo blanked all terminals ([4445883](https://github.com/reymooy27/infinite/commit/44458835e4bbaa8e5d9bd03c4ad4055b767b421e))

## [1.7.0](https://github.com/reymooy27/infinite/compare/infinite-v1.6.0...infinite-v1.7.0) (2026-10-27)


### Features

* **mobile:** move voice button into quick bar ([04e9681](https://github.com/reymooy27/infinite/commit/04e9681f2d82e35476cee519f35c9040c4b2953f))
* **opencode:** @ file mention autocomplete ([151dc3c](https://github.com/reymooy27/infinite/commit/151dc3c3d2d05c4ad6203498730ab05c4a1ea0cf))
* **opencode:** add chat font size setting ([a03b079](https://github.com/reymooy27/infinite/commit/a03b079e56f98aec73e582bd21ae114121ec868d))
* **opencode:** add voice input to composer ([c18320d](https://github.com/reymooy27/infinite/commit/c18320dfc3ec92ebaf7d36001e83fe35fb531e3a))
* **opencode:** attachments, plan checklist, highlighted code ([4fb8019](https://github.com/reymooy27/infinite/commit/4fb8019052878d1c1aa349af8534114ae11204e9))
* **opencode:** fullscreen overlay in focus mode ([17c8993](https://github.com/reymooy27/infinite/commit/17c8993108b64590aaf05c842856d5108716cd1e))
* **opencode:** model picker + mobile session bar ([1d3cb4d](https://github.com/reymooy27/infinite/commit/1d3cb4d020088c6dc1ac4ed09f3790d5bb46e47b))
* **opencode:** OpenCode web workspace, full chain ([b3d7c81](https://github.com/reymooy27/infinite/commit/b3d7c815f1e15d97d6c6aa519c2ad71ec7653b0c))
* **opencode:** plan/build mode toggle ([422761e](https://github.com/reymooy27/infinite/commit/422761e568a99f839561ce6b225c4697eaeb23ea))
* **opencode:** portable hostd setup for open-source users ([9644cd9](https://github.com/reymooy27/infinite/commit/9644cd9316dfaff3802dd13ac63c119dcb2d2fc8))
* **opencode:** real model picker from opencode catalog ([9072089](https://github.com/reymooy27/infinite/commit/90720891189c52c33c2f4aa12abaced0e6446121))
* **opencode:** run serve on host via daemon ([09776ac](https://github.com/reymooy27/infinite/commit/09776ac57ab8675a57c7e9715d65bbbb6d98a547))
* **opencode:** session picker modal like model picker ([2e4f57b](https://github.com/reymooy27/infinite/commit/2e4f57b9c995516591233846ec71451596dd41e1))
* **opencode:** show busy indicator per session ([5770cfe](https://github.com/reymooy27/infinite/commit/5770cfedcf11e1ecff73ac248be65c229d98454e))
* **opencode:** slash command autocomplete ([2fb3011](https://github.com/reymooy27/infinite/commit/2fb30119b5d5479d704ab762e51cbe051e12e8ee))
* **server:** add opencode serve manager and HTTP/SSE proxy routes ([d98db3d](https://github.com/reymooy27/infinite/commit/d98db3dd1d427a4b0a78f7c3cc18a9e26b0563b8))
* **terminal:** inline ghost completion at cursor ([512ea0a](https://github.com/reymooy27/infinite/commit/512ea0aba33e289b0a0e8da0c1d82d287ce9c5c3))
* **ui:** inline opencode panel in focus mode ([d693ab8](https://github.com/reymooy27/infinite/commit/d693ab86a80384562b1c296bd1d470e013e583ca))
* **ui:** OpenCode chat window app ([202ec75](https://github.com/reymooy27/infinite/commit/202ec7516c37fe7db1646cac09cccc440095cbda))
* **ui:** OpenCode panel in focus mode ([95de81c](https://github.com/reymooy27/infinite/commit/95de81ce997779b91065e839c537f6f7caac0ce0))


### Bug Fixes

* **focus:** fit toolbars on narrow screens ([501fbb9](https://github.com/reymooy27/infinite/commit/501fbb90bf9453aa56b6f24d6803f4eb99409b6d))
* **focus:** hide project tab strip on mobile ([77775ba](https://github.com/reymooy27/infinite/commit/77775ba9a7885b77c5995e2b776c8b1d5df3e2b5))
* **focus:** move OpenCode btn next to editor ([ade7dab](https://github.com/reymooy27/infinite/commit/ade7dab18be30ca7ef30ce439153703a34644912))
* **mobile:** anchor shortcut drawer to styled box ([ebed980](https://github.com/reymooy27/infinite/commit/ebed9809789e6129344ee3fae59a888713382632))
* **mobile:** raise shortcut drawer above maximized window ([f0566bb](https://github.com/reymooy27/infinite/commit/f0566bb6093dfc864922922e0be1e1555a0a321d))
* **nginx:** no-store index.html ([f7c1f85](https://github.com/reymooy27/infinite/commit/f7c1f854cc9c06ac7c1dd16c9058c1acfcc8ff71))
* **opencode:** clear stuck sending state on project switch ([c5cfd8b](https://github.com/reymooy27/infinite/commit/c5cfd8bd2288f3c1d679ea9feeaaf8607a6e1ea9))
* **opencode:** close button, block swipe while open ([d40a08c](https://github.com/reymooy27/infinite/commit/d40a08c67c042984b0d5483a030d86766486679b))
* **opencode:** compact single-row header ([c4ea034](https://github.com/reymooy27/infinite/commit/c4ea034642bf6975bc7c589129a30f0bdb8c8af0))
* **opencode:** derive busy from active session messages ([ba54bdf](https://github.com/reymooy27/infinite/commit/ba54bdf76ca0955766413d50b48e78ce6f8527c1))
* **opencode:** drop extra session button, picker only from old selector row ([85f9ad4](https://github.com/reymooy27/infinite/commit/85f9ad4418672ee36aa990036c59eeb040f5b850))
* **opencode:** handle question.v2 events ([a602166](https://github.com/reymooy27/infinite/commit/a602166f41a1530a52fe0300966bff8fc1e60bb0))
* **opencode:** hydrate pending question on poll ([294eb06](https://github.com/reymooy27/infinite/commit/294eb064274be597ffa12770d838920c09bc266c))
* **opencode:** keep server on close, add turn loader ([83c1d4d](https://github.com/reymooy27/infinite/commit/83c1d4de5bfccf11783f1048db5b77905f5ae447))
* **opencode:** make stop kill process group and cancel in-flight start ([471cb4f](https://github.com/reymooy27/infinite/commit/471cb4feab66daf77721744a90cb5f633f3f8925))
* **opencode:** raise nginx api proxy timeouts ([f3bac33](https://github.com/reymooy27/infinite/commit/f3bac33df83f4f20be67b6097520982c32f0e316))
* **opencode:** reset running state on project switch ([77c36cf](https://github.com/reymooy27/infinite/commit/77c36cfdb4d595760ecf1a9640e1808241fb5094))
* **opencode:** scope thinking spinner to active session ([bd8b1b9](https://github.com/reymooy27/infinite/commit/bd8b1b9ac0cf7ec1953cd7845edead1981033c92))
* **opencode:** session delete, stale serve reaper ([bde139a](https://github.com/reymooy27/infinite/commit/bde139acfcf8ba9756f59aa9cbdf3fc0641ad552))
* **opencode:** stable state, bottom scroll, role colors, real /model ([a8b4d8a](https://github.com/reymooy27/infinite/commit/a8b4d8a8a69724c07e84abe32f9fce3463e5d5da))
* **opencode:** stop composer collapse & side-scroll ([e3f2f69](https://github.com/reymooy27/infinite/commit/e3f2f69d3d3222a4c03280e6f651c27b4b480e13))
* **opencode:** wire onClose to overlay ([d898bb1](https://github.com/reymooy27/infinite/commit/d898bb18801ba7230e4383a4840ef8ef2baa627d))
* **terminal:** gate ghost suggest on cursor row not buffer end ([a2b2892](https://github.com/reymooy27/infinite/commit/a2b2892fa0109ada66241e924d531fc6d1a584c5))
* **terminal:** ghost suggest never rendered (xterm 6 decoration API) ([8b376ac](https://github.com/reymooy27/infinite/commit/8b376ac449ca93502512a830a2f35868278cf8f3))
* **terminal:** pin ghost suggest to live cursor each frame ([2973059](https://github.com/reymooy27/infinite/commit/2973059d79b9a1ea54206e95b310edb08c84cac8))
* **terminal:** quickbar flows above ghost row ([4d19764](https://github.com/reymooy27/infinite/commit/4d197648dbb93b35f584f3023093f4d824a889a3))


### Performance Improvements

* **opencode:** keep panel mounted, fix table overflow ([44b5527](https://github.com/reymooy27/infinite/commit/44b55272cbe7d295d6d5b804aa279c1c92f3df2b))
* **opencode:** stream via local SSE apply ([a968039](https://github.com/reymooy27/infinite/commit/a968039c521e41a6da8bfb3faf54c4e6bed0bd06))

## [1.6.0](https://github.com/reymooy27/infinite/compare/infinite-v1.5.0...infinite-v1.6.0) (2026-09-30)


### Features

* **projects:** quick switch via toggle & tabs ([58ac81b](https://github.com/reymooy27/infinite/commit/58ac81b66c3216c15d7964cb22c805d86ad65810))
* quick project switch, disk cleanup, mobile & tunnel fixes ([61f02fc](https://github.com/reymooy27/infinite/commit/61f02fc40f83b8891043d563680a79bb5726539d))
* **sysmon:** disk cleanup with measured reclaim ([8e0f159](https://github.com/reymooy27/infinite/commit/8e0f159c42696562f70b7f0922f91080282bcd9a))


### Bug Fixes

* **dev-browser:** render tunneled vite apps ([04291b8](https://github.com/reymooy27/infinite/commit/04291b8f918217d79c2826bd0222d3c85a5254da))
* **devbrowser:** keep URL-bar focus, prefill SSH host, tunnel its IP ([9a6caf7](https://github.com/reymooy27/infinite/commit/9a6caf7db0f10417a116e62fd482ee57ca629eed))
* **focus:** fixed-width terminal switcher ([8f46e1f](https://github.com/reymooy27/infinite/commit/8f46e1f21ca31edfb8946ed8bd8d82fe0802e8a4))
* **focus:** mic drag no longer swipes ([3f2847f](https://github.com/reymooy27/infinite/commit/3f2847f71758d848a51e210d9b25b4d17d1ccd41))
* **focus:** stop quickbar swipe conflict ([5917e35](https://github.com/reymooy27/infinite/commit/5917e35f3dff0ef9a32ff5a45f13b6802b51c832))
* **focus:** swipe never opens keyboard ([f6c7383](https://github.com/reymooy27/infinite/commit/f6c7383973f9527159d44d3e6920f579e51ae1ca))
* **mobile:** native keyboard resize, no iOS focus zoom ([3934c9e](https://github.com/reymooy27/infinite/commit/3934c9e11924d820ee78dd6b2ec36b7c967f7abd))
* **mobile:** smooth keyboard open/close for terminal ([3e25178](https://github.com/reymooy27/infinite/commit/3e251784a2030e5edaad7cdb6fcbbc22aaa4438f))
* **projects:** no keyboard pop on project switch ([6a4a30c](https://github.com/reymooy27/infinite/commit/6a4a30ceca51e6a8a2ba0196eb4421bd33487569))
* share mic button position across all terminals ([324d2ca](https://github.com/reymooy27/infinite/commit/324d2ca7cad6f81cd73d31e03e92fdf858df9411))
* **ssh:** single-flight tunnels, survive channel errors ([0db2111](https://github.com/reymooy27/infinite/commit/0db21113475d975bb1a233b80f5c48ed42b717a6))

## [1.5.0](https://github.com/reymooy27/infinite/compare/infinite-v1.4.0...infinite-v1.5.0) (2026-09-24)


### Features

* gate mobile SSH UI behind focusMode ([05a6367](https://github.com/reymooy27/infinite/commit/05a636740b50fe8c9531b1cc0e4808fe57e6ca54))
* **suggest:** common-command fallback, mobile inset padding ([4ceafe9](https://github.com/reymooy27/infinite/commit/4ceafe9184d5e8655475d3dc43379a336e2e0bd4))
* **suggest:** hide in focus mode, only in canvas SSH window ([8633ab3](https://github.com/reymooy27/infinite/commit/8633ab30c799b8ba1e48b7892894f50ebad1a2e4))
* **suggest:** Termius-style floating popup in terminal ([c3243ee](https://github.com/reymooy27/infinite/commit/c3243eeea7853c3ee534716c142637b6fc752420))
* swipe left/right switches terminal in focus mode ([5c8c068](https://github.com/reymooy27/infinite/commit/5c8c068ae5ac0c84bd7cfe95741a7b5138555df4))
* **sysmon:** OpenVPN toggle in network card ([23f2e4b](https://github.com/reymooy27/infinite/commit/23f2e4b64d9db709b4216aa895390005baddf48d))
* **terminal:** Termius-style command suggestions strip ([f49dac6](https://github.com/reymooy27/infinite/commit/f49dac6432c8702dc83563a8899edcc39aa63366))
* **vpn:** local profile directory picker ([9b07708](https://github.com/reymooy27/infinite/commit/9b0770803aa715287805e2293b43dd0e9a712f45))
* **vpn:** profile upload, delete & auth-user-pass ([d1a220e](https://github.com/reymooy27/infinite/commit/d1a220ee0f34e3af7c987fd5b095f1feeab90871))


### Bug Fixes

* **suggest:** complete instead of execute, show only on input ([c9bac73](https://github.com/reymooy27/infinite/commit/c9bac73d533cb88f911771bb796671edd769df9a))
* **suggest:** dismiss popup after selection ([bd944af](https://github.com/reymooy27/infinite/commit/bd944af01ec4b7ee2cc9c864fc4177309ad4d116))
* **suggest:** gate suggestions to shell prompts ([a3bdb08](https://github.com/reymooy27/infinite/commit/a3bdb08887843669f024408f423510c2d01784e6))
* **suggest:** show in mobile focus mode too ([dcafb65](https://github.com/reymooy27/infinite/commit/dcafb65aacbade7a24cfefcc74702b0000738c18))
* **terminal:** stop duplicate chat on session re-attach ([4811e86](https://github.com/reymooy27/infinite/commit/4811e86b219f8e19abe7e5c117b8c1344a0d278d))
* **voice:** recover session when onstart never fires ([0dae5e6](https://github.com/reymooy27/infinite/commit/0dae5e6d9c1023745fbd2a647673e46dc07ecdae))

## [1.4.0](https://github.com/reymooy27/infinite/compare/infinite-v1.3.0...infinite-v1.4.0) (2026-09-16)


### Features

* drive tmux copy-mode scrolling when autoTmux is on ([b892c1f](https://github.com/reymooy27/infinite/commit/b892c1fa79ae0a628ff8edeb03a594ff44fc6a1b))
* focus mode close shortcut, terminal image upload, voice fixes ([e4260b4](https://github.com/reymooy27/infinite/commit/e4260b43f4c3f0992cabd11b69c2e6688ceb1b89))
* **focus:** Ctrl+Shift+Q to close tab/window ([78fe320](https://github.com/reymooy27/infinite/commit/78fe32019919e99919b1a8031971cb4d99a3246f))
* **terminal:** add image paste via Kitty graphics protocol ([2fae06b](https://github.com/reymooy27/infinite/commit/2fae06bc1223e1bcf9eced0280116aea9369409f))
* **terminal:** intercept image on browser Ctrl+V, auto-trigger paste ([663fbaa](https://github.com/reymooy27/infinite/commit/663fbaa2bfe9404bc079a82a33246298baf1918c))
* **terminal:** set remote clipboard after image upload ([c22aea4](https://github.com/reymooy27/infinite/commit/c22aea43ce304732b45ab2c2d8b63efaef2a80bb))
* **terminal:** upload images to infinite-images/ subfolder ([ed1a903](https://github.com/reymooy27/infinite/commit/ed1a90361417b5246683837d5fea23d870307009))
* Termux-style mobile terminal scroll behavior ([3953051](https://github.com/reymooy27/infinite/commit/395305143293d22742251b64d610d982e8ea3d3f))


### Bug Fixes

* batch tmux copy-mode entry + scroll in one PTY write ([8675444](https://github.com/reymooy27/infinite/commit/86754444859d9755e22e79486d46b44df22bc57a))
* close git/code-editor panels on outside click in focus mode ([f29867f](https://github.com/reymooy27/infinite/commit/f29867f168442e1804b8226c77c37ad69adc7cc5))
* resolve TDZ crash in touch-scroll effect ([42a39e1](https://github.com/reymooy27/infinite/commit/42a39e13f3bf06ecb4b50428b577d7f5f4a9d5ce))
* **terminal:** image picker uploads via SFTP, types [@path](https://github.com/path) into input ([ca74b63](https://github.com/reymooy27/infinite/commit/ca74b63fe40aa8118e21de01e8a11178565808d1))
* **terminal:** upload destPath must be full file path; tolerant set-clipboard ([03fff9c](https://github.com/reymooy27/infinite/commit/03fff9ccebd4929f0af55ff62e6f043635a49599))
* **terminal:** upload images into project dir for [@mention](https://github.com/mention) attach ([27c45dd](https://github.com/reymooy27/infinite/commit/27c45ddd83aabbc9641deff9e18d32322fdbca8d))
* **voice:** flush last utterance before detaching on stop ([f2e5f10](https://github.com/reymooy27/infinite/commit/f2e5f1056ec7de25a3375f5ed512b931a76cf3b8))
* **voice:** retry mic start and widen tap tolerance ([f6d1544](https://github.com/reymooy27/infinite/commit/f6d15447394d482b3ca3151e13b8feb580059deb))
* **voice:** stop duplicate transcript on re-emitted results ([ed15c99](https://github.com/reymooy27/infinite/commit/ed15c99c5a19075c63c02bd89140fd39f57df48e))
* **voice:** survive long-recording session drops ([74d25e9](https://github.com/reymooy27/infinite/commit/74d25e9a895af91a742bfd9ec53480105294488b))


### Reverts

* back to xterm-only scrolling (no tmux copy-mode) ([48bedde](https://github.com/reymooy27/infinite/commit/48bedde0c1864147f49d832c10b944032229b4fc))

## [1.3.0](https://github.com/reymooy27/infinite/compare/infinite-v1.2.0...infinite-v1.3.0) (2026-09-09)


### Features

* add ai commit message generation ([ab3bc06](https://github.com/reymooy27/infinite/commit/ab3bc06a47e489c70e9ff494842216a778dd1e47))
* add api key management ([925e76f](https://github.com/reymooy27/infinite/commit/925e76ff1f966b239e968171de81438cff3a6101))
* add authentication with NextAuth.js v5 ([a9cf572](https://github.com/reymooy27/infinite/commit/a9cf572f2521a5e0046213f1880ff0ead47a7043))
* add browser close/back button confirmation modal ([1234600](https://github.com/reymooy27/infinite/commit/12346006353f54cbac281de5394d3e56312ee34c))
* add bulk file transfer ([c53fd3c](https://github.com/reymooy27/infinite/commit/c53fd3cf91f4cb13d30fcc006946daaa264df7ef))
* Add canvas transform and window focus on drag ([f08ea67](https://github.com/reymooy27/infinite/commit/f08ea6748d53f72455cc6922667ae3a294a83a8c))
* add close window button in focus mode ([87cbeec](https://github.com/reymooy27/infinite/commit/87cbeec4001f5e2a23252d6cbefef687d57693bd))
* add coding agent shortcut to dock ([5b1b48d](https://github.com/reymooy27/infinite/commit/5b1b48d48ec77743f8f0be19fab4796d34955c2a))
* add coding agent shortcut to focus mode ([248cdf4](https://github.com/reymooy27/infinite/commit/248cdf442495f2e5d4faeb8cffefa7d4183b929c))
* add commit file tree to git panel ([746b4f1](https://github.com/reymooy27/infinite/commit/746b4f1b81c3319468fca7f6b745c45f1ac7e771))
* add diff view when clicking git changes ([faebb9e](https://github.com/reymooy27/infinite/commit/faebb9e3424a6af5b23fd0447bf6f7c694660047))
* add Docker Compose setup (frontend + WS server + PostgreSQL) ([4a76d0f](https://github.com/reymooy27/infinite/commit/4a76d0f62bda9d0abf18ef2de5d726cd008edf04))
* add Docker manager window ([04c23a0](https://github.com/reymooy27/infinite/commit/04c23a0eb02f4d3562fc2d172964e10a3623f214))
* add Docker multi-stage setup with nginx frontend ([9712a3c](https://github.com/reymooy27/infinite/commit/9712a3c499f21c0b6af6538984d26dae25c110e7))
* add Fly.io server deployment and connect frontend ([4579026](https://github.com/reymooy27/infinite/commit/4579026a8424de0a15ff23aca42267a5a2da2b80))
* add focus mode (terminal-only UI) ([f9488b3](https://github.com/reymooy27/infinite/commit/f9488b3c31ea522783dc748f42813304d02eef48))
* add focus mode page controls ([58ff31d](https://github.com/reymooy27/infinite/commit/58ff31d056044002c6b5f4afcf163c5232d6146a))
* add folder downloads ([930ff33](https://github.com/reymooy27/infinite/commit/930ff33d0884e4de8942ec34e7d249cf2ccdffe1))
* add fullscreen maximize with resetZoom ([f296e21](https://github.com/reymooy27/infinite/commit/f296e214a4f55b3f959723ae28940fdd99c2cbc3))
* add git action api ([7f0b854](https://github.com/reymooy27/infinite/commit/7f0b8547cc8b56caa3fc5f9ce5f414b8aed858ea))
* add git keyboard workflow ([6a3cb71](https://github.com/reymooy27/infinite/commit/6a3cb717ae50c11b83f3e99923863ed4790b3f96))
* add Git panel to canvas dock ([7dff72f](https://github.com/reymooy27/infinite/commit/7dff72f749ebc59793d7cfb6f4b3be8b9cbd4e8b))
* add git workspace controls ([d700b47](https://github.com/reymooy27/infinite/commit/d700b47fe99d38d791c6930fbc5ea64fa3eed40f))
* add GitHub redirect buttons to git panel ([de1f47f](https://github.com/reymooy27/infinite/commit/de1f47f5bb57eb060b86584a8290ff3582d7383a))
* add loader while coding agent starts ([46ec55e](https://github.com/reymooy27/infinite/commit/46ec55e1dad4d60c679993ad6e86f4532f9696a4))
* add loading skeleton to SSH manager list ([e81106e](https://github.com/reymooy27/infinite/commit/e81106e0a251419e7447e73c9669798729cf51c0))
* add local JetBrains Mono fonts ([013378a](https://github.com/reymooy27/infinite/commit/013378a7a48bdcbf1fb156204a73676ff153fc96))
* add logging to API routes and server ([83e90c2](https://github.com/reymooy27/infinite/commit/83e90c22349f03a8ffc088dc4d48f9e5312db205))
* add Notes app, markdown support, and port changes ([19c5159](https://github.com/reymooy27/infinite/commit/19c515943636e803633524b6fa9e28aeb390e925))
* add PWA support (manifest, service worker, offline caching) ([a71c849](https://github.com/reymooy27/infinite/commit/a71c849768018287b06f2f4a0191f24f53efaaea))
* add SSH terminal, window controls, and connection picker modal ([dfa6eb9](https://github.com/reymooy27/infinite/commit/dfa6eb9271cf52ab8b039dc48a04d389a6a3f1a4))
* add tmux window manager ([ff0e026](https://github.com/reymooy27/infinite/commit/ff0e02682b64cee1dfa8adfcf08031d35bc84354))
* add voice input, mobile UX improvements, and terminal scroll ([ac0a49d](https://github.com/reymooy27/infinite/commit/ac0a49d121a8e89c904fba3a75eeea7a4942083a))
* agent relay for private/Tailscale SSH connections ([23055b1](https://github.com/reymooy27/infinite/commit/23055b119fe6dcd8f3d7e90d110854cea60fb9e9))
* allow drag from buttons, add blue border on drag ([9990d2b](https://github.com/reymooy27/infinite/commit/9990d2b327beb8b698044c30c60b7b855331848e))
* auto-title terminal from OSC 0/2 program titles ([a5a9a1e](https://github.com/reymooy27/infinite/commit/a5a9a1e0a2e7fd10f41ac466ca943cbd6658f492))
* background color setting with body sync ([29d787d](https://github.com/reymooy27/infinite/commit/29d787dd9efa5de283cca2e7eee345aac355c6fc))
* bookmarks API, auth schema, layout multi-user support ([3219389](https://github.com/reymooy27/infinite/commit/3219389f765bd111331e64f74957e525bf3ba409))
* browser stealth mode, mobile keyboard, xterm fixes, maximize resize handles ([c721916](https://github.com/reymooy27/infinite/commit/c7219162f83b49dc2bba1367e70dd3c1949e40af))
* **browser:** add puppeteer-powered browser window ([1bc22ef](https://github.com/reymooy27/infinite/commit/1bc22efa0d391e834205e5e4bfa898e5190fe381))
* **browser:** default to Google search for non-URL input ([c398820](https://github.com/reymooy27/infinite/commit/c398820026dde872404dc19b60dd0088eb45d496))
* **canvas:** add click-to-place window placement with crosshair cursor ([30cf5fe](https://github.com/reymooy27/infinite/commit/30cf5fe2a6bcf4d67a2b8b38de25e53d6f3719ee))
* **canvas:** add Excalidraw-style zoom controls in bottom-left corner ([bb13585](https://github.com/reymooy27/infinite/commit/bb135851f9bab472f04937eaffe027ae86e8d3b2))
* centralize panel state with Zustand stores & add code editor panel ([99e902f](https://github.com/reymooy27/infinite/commit/99e902f2d0737b396325230e3e56b7f88cc1bbfa))
* console off by default, quick access pinning for DevBrowser ([57b6941](https://github.com/reymooy27/infinite/commit/57b69418f7117082c5f7910f3da72a3003d5ed6a))
* customizable QuickBar buttons in terminal settings ([a2de1f3](https://github.com/reymooy27/infinite/commit/a2de1f365d98a6f3bce8be17a001e8f307f9256b))
* dedicated /login page, redirect unauthenticated users, extend session to 30 days ([6669724](https://github.com/reymooy27/infinite/commit/666972492c71e4dcaf0706f23b8d9615fa57365e))
* default zoom 10%, center on topmost window on load ([112b712](https://github.com/reymooy27/infinite/commit/112b7124f687dd27d939a83fdf8f114f0b65cdc6))
* dock with focus button, mobile-friendly drag, and window double-click focus ([b2f16ea](https://github.com/reymooy27/infinite/commit/b2f16eaa8f0386bd7ef0f635b062c3c36d001513))
* **dock:** merge browser launchers ([eb4a1f6](https://github.com/reymooy27/infinite/commit/eb4a1f6d48cbf0c5ccb04b7ea1337ab4bc67cd20))
* draggable voice mic button ([ad9940f](https://github.com/reymooy27/infinite/commit/ad9940f74146cebd0ece9f5ab1608b51f83d0317))
* **focus-mode:** add j/k navigation with scroll-follow and Ctrl+Shift+K refresh ([75caec8](https://github.com/reymooy27/infinite/commit/75caec8b7ed3211e5fdeb46f33ccb2174cbf7971))
* **focus:** add git changes sidebar ([9813dd0](https://github.com/reymooy27/infinite/commit/9813dd0950de3cda5ab4cd4bc3f755c4c129c0ac))
* global file transfer via /ws/sftp endpoint ([abb3e0e](https://github.com/reymooy27/infinite/commit/abb3e0e27145ce27b94ce9fb358138d11a57f8b4))
* implement persistence, mobile optimizations, and startup scripts ([7c84823](https://github.com/reymooy27/infinite/commit/7c84823f91df6bb00113ec1b919f0965245bde43))
* improve api key ui ([6317521](https://github.com/reymooy27/infinite/commit/63175215f779cb49ea8649911993f1cbea37e06e))
* improve ssh connection flows ([4416b87](https://github.com/reymooy27/infinite/commit/4416b8790847dce7e71cf396dd488dda8fa4e57b))
* increase pinch zoom sensitivity (step 2→5) ([7dca7fa](https://github.com/reymooy27/infinite/commit/7dca7faf2d4aa8b5b268976a9f676d0cf39e4e24))
* initialize infinite canvas spatial UI dev tool ([4310134](https://github.com/reymooy27/infinite/commit/4310134581d3d360be6548fe3c6724bcd97c2d88))
* lucide icons, dev browser console, SSH shortcuts, bottom sheet, resize persistence ([94227c4](https://github.com/reymooy27/infinite/commit/94227c4273a5a643cba0442d908b11d924eb6941))
* make coding agent button larger and below new tab ([7578b64](https://github.com/reymooy27/infinite/commit/7578b6409a974ebc3ed43875706cb9fb476fb8cc))
* make dock draggable on mobile ([60637a1](https://github.com/reymooy27/infinite/commit/60637a18d4cfdce8c9f67975525103d28c57525a))
* manual load button instead of auto-fetch providers ([a679a49](https://github.com/reymooy27/infinite/commit/a679a49cd84c44d956717a7ff8e2ea3524aee81e))
* migrate database from Postgres to SQLite ([1b8ac35](https://github.com/reymooy27/infinite/commit/1b8ac354e1f65cccd0d516215c1eeca70b577678))
* migrate Next.js APIs to Express backend, switch to Vite ([94adbe1](https://github.com/reymooy27/infinite/commit/94adbe15ff51675365703445d2c091fbc3fdc506))
* mobile optimized, add script tunnel ([f6774bc](https://github.com/reymooy27/infinite/commit/f6774bc0c0459a011c0b5c7c695b066311550a03))
* mobile UX improvements, file search, and keyboard shortcuts ([4fdb3a3](https://github.com/reymooy27/infinite/commit/4fdb3a35b76e789c6e235a6bc2c79b7b1931331e))
* mobile-friendly shortcut UI with QuickBar and swipeable drawer ([ff3bd2b](https://github.com/reymooy27/infinite/commit/ff3bd2baed521b7020b1c6ae747c3f8bd56dfb22))
* **mobile:** add responsive layout for dock, sidebar, and windows ([c7e3572](https://github.com/reymooy27/infinite/commit/c7e3572d59fb30347cefdbaf9fc2c125126b11f2))
* **mobile:** raise terminal above keyboard in focus mode ([f3060f5](https://github.com/reymooy27/infinite/commit/f3060f51733e26db9b5c3990e994eff50b0e2f76))
* move coding agent shortcut to tab panel in focus mode ([a462ba8](https://github.com/reymooy27/infinite/commit/a462ba8a651421520e91e18e63dc10851c2c52c2))
* navigation indicator above dock points to nearest window when viewport is blank ([c2054dc](https://github.com/reymooy27/infinite/commit/c2054dc075824e6492f8588082e07941a5748977))
* open terminal links externally ([bec7931](https://github.com/reymooy27/infinite/commit/bec7931d5e86ff296280e82b9a72c0b04baeb035))
* open terminal links in Dev Browser instead of new tab ([e107867](https://github.com/reymooy27/infinite/commit/e107867790ba2a9b42689f41d0a6d6eaa3f13991))
* open transfers in canvas windows ([6120879](https://github.com/reymooy27/infinite/commit/6120879402d9e24ccdff6a139a3fcf3b29e1686e))
* persist ai keys ([d11ea3c](https://github.com/reymooy27/infinite/commit/d11ea3c96893e4de2ee79e597098145ae7ca03a2))
* **projects:** add file and folder pickers ([c2be0c4](https://github.com/reymooy27/infinite/commit/c2be0c428a9bf7c42c691333ac187448c7310a3e))
* **projects:** sort switcher by recent open ([d986cc6](https://github.com/reymooy27/infinite/commit/d986cc61c548c712b326fb68f8333e703267621e))
* **push:** web push notifications that survive a closed tab ([ed34fb8](https://github.com/reymooy27/infinite/commit/ed34fb81adcd26f62f312d51af79019bce77e147))
* remove API key management feature ([1d6092d](https://github.com/reymooy27/infinite/commit/1d6092dbe82b07d3ba40c45803031d00389c51c1))
* remove OAuth login, switch to local-only mode (no userId required) ([b587c42](https://github.com/reymooy27/infinite/commit/b587c42189963ff0e2cc2f64f0c251f4260defde))
* remove quick bar slot limit and add default terminal shortcuts ([723e648](https://github.com/reymooy27/infinite/commit/723e6480e8af2be527e8a61f448b9decf1429a63))
* render git changes as tree ([4e53bc5](https://github.com/reymooy27/infinite/commit/4e53bc54cb00de8c4b09a193a15e384b95a1c54f))
* replace dock icons with lucide-react icons, add browser to dock ([9d37cb2](https://github.com/reymooy27/infinite/commit/9d37cb21ed8136d0801f073031e23115c21f2624))
* restore browser/puppeteer support on server ([83015e1](https://github.com/reymooy27/infinite/commit/83015e1cbd4d86ec1ff1b83256de0b5cfc063bae))
* set default canvas zoom to 50% ([6efe7cb](https://github.com/reymooy27/infinite/commit/6efe7cb86a88c230dfd5714b58a8b494e25835ab))
* **settings:** unify terminal and tmux shortcut selection in quick bar ([f7f9ea9](https://github.com/reymooy27/infinite/commit/f7f9ea9d8b780f64ccc82ee70e5fc1d61bc5cfe0))
* show commit diff on history item click ([cb8ae6f](https://github.com/reymooy27/infinite/commit/cb8ae6fc589c2f06398c0884cdadb90618a9a3b5))
* show Docker Manager in focus mode ([bd9614d](https://github.com/reymooy27/infinite/commit/bd9614d8e8a21e7d5754a627598cfca638b58dd5))
* split ai providers and keys into separate models ([13943b8](https://github.com/reymooy27/infinite/commit/13943b8f9a7c7bd30f08a64c043769e2f27fb2bc))
* SSH local tunnels, remote localhost in DevBrowser, settings panel ([b06af5d](https://github.com/reymooy27/infinite/commit/b06af5d8d6dadfa1e4b48ffd67a8c095f23b954b))
* **ssh:** add next terminal switcher ([c204752](https://github.com/reymooy27/infinite/commit/c2047529274edfd19be74e94fc4f074fef295c32))
* **ssh:** auto-kill tmux session on terminal window/tab close ([af92828](https://github.com/reymooy27/infinite/commit/af92828802e22e081b0aff7cd3f4a96b328c06c4))
* **ssh:** cycle next across terminals ([ec7f3f0](https://github.com/reymooy27/infinite/commit/ec7f3f0cca2445f89d3c052611c04cb619d97415))
* **ssh:** push terminal above mobile keyboard ([a9dea93](https://github.com/reymooy27/infinite/commit/a9dea93e7d8295d2052d409cc7bcf906a249d9e5))
* **switcher:** show recent requests ([68ae925](https://github.com/reymooy27/infinite/commit/68ae925f02fa7747ef801c45fce6e65f3a639633))
* **sysmon:** btop-style system monitor over SSH ([7a8d3a2](https://github.com/reymooy27/infinite/commit/7a8d3a257baa4e4c79d72181e4fd1a1a2ffbb3f8))
* terminal font size setting (8-24px) ([fc7c1e8](https://github.com/reymooy27/infinite/commit/fc7c1e8d18cf0db8420c6c6c3afec579cf5ed3e0))
* **terminal:** hide bootstrap from screen and shell history ([b1cb571](https://github.com/reymooy27/infinite/commit/b1cb571fb28211af7a0ec608add61c8b7aa7923d))
* **terminal:** OS notification on terminal bell ([afe9d18](https://github.com/reymooy27/infinite/commit/afe9d1890e849baa17bac5e5101d318f5a1a1227))
* test ai provider keys ([f681133](https://github.com/reymooy27/infinite/commit/f681133bab5ed3bc96ad48ec60006a56a78d4453))
* unify file transfer modes ([b157d01](https://github.com/reymooy27/infinite/commit/b157d01ab6155ba31be5ed6bc154a3e546d18637))
* **usage-panel:** add Error Log section for 9router request errors ([7cdfc12](https://github.com/reymooy27/infinite/commit/7cdfc1240789fc3eb8f6b47ac1dc0014227b6852))
* **usage:** add 9router usage viewer ([f5858de](https://github.com/reymooy27/infinite/commit/f5858deb2d521f251928069b7c91299279e04101))
* **usage:** add switcher recap ([b2d0411](https://github.com/reymooy27/infinite/commit/b2d041158b8630a5cbe8b9dc09c04a7156e5bd04))
* VS Code-like editor with Monaco (syntax highlight, autocomplete, git diff) ([2305ca6](https://github.com/reymooy27/infinite/commit/2305ca629cd6473f883639a99332547f27a275ae))
* window manager dock menu, rename windows, fix xterm-256color ([cf70e8f](https://github.com/reymooy27/infinite/commit/cf70e8f699dd52427b1895a501da4febc2546b84))


### Bug Fixes

* add --host 0.0.0.0 to vite dev server ([9cf3c69](https://github.com/reymooy27/infinite/commit/9cf3c6950e79467c5bc8d239e5b278217650b658))
* add loading skeleton to AgentPanel ([e900855](https://github.com/reymooy27/infinite/commit/e900855a97014eead598d5bfb999fcf6254ebd53))
* add loading skeleton to SSH connection picker modal ([4372331](https://github.com/reymooy27/infinite/commit/43723311c9e01753ad600e40a776a70ecd73ab17))
* add tmux focus mode ([5c88fde](https://github.com/reymooy27/infinite/commit/5c88fdeb813294696d27d5201b22e4d338492471))
* agent install command points to local node script ([dfbf7b7](https://github.com/reymooy27/infinite/commit/dfbf7b7d62d3211f78ab9aff89ce35c54974c243))
* allow pull-to-refresh on login screen ([b44dd57](https://github.com/reymooy27/infinite/commit/b44dd573c9eaa61b1196ce599a41851a015686cf))
* allow wss://*.ts.net in CSP connect-src ([72e9c3c](https://github.com/reymooy27/infinite/commit/72e9c3c0ef02dea4874c39718ebc899581ac5841))
* block auxclick instead of mousedown for terminal ([8a183ff](https://github.com/reymooy27/infinite/commit/8a183ff8cfbc191de91b0e8d37741c2bb19ab78c))
* broken recent usage styling in project switcher modal ([02d46a7](https://github.com/reymooy27/infinite/commit/02d46a7c1838895fdcffdacdfb6d6c1739d12b5c))
* browser http and perf ([d73d7cd](https://github.com/reymooy27/infinite/commit/d73d7cd42f2842c03279054c57c8b7f31c8c8332))
* **browser:** close idle chromium ([066ae0b](https://github.com/reymooy27/infinite/commit/066ae0bd203d3a58a44112ed4427d7843c1e0342))
* **canvas:** recenter windows after focus mode ([560ac82](https://github.com/reymooy27/infinite/commit/560ac82adc30d266343b35d3946e1b67a28f863c))
* **canvas:** restore viewport after focus mode ([e893615](https://github.com/reymooy27/infinite/commit/e8936159c2227b5931c54b55878d50e7b6adb4e9))
* close SSH window when closing its last tab ([beb3ec9](https://github.com/reymooy27/infinite/commit/beb3ec9ccb60743a06552d3a41e71ffd6395c244))
* coding agent connection and autoCommand timing ([61d05c2](https://github.com/reymooy27/infinite/commit/61d05c2e1153517069b3c42d086cf4ea14fedca1))
* compact git panel layout ([7b1e8b7](https://github.com/reymooy27/infinite/commit/7b1e8b7febd407db52f641dad85864c40941aa7d))
* correct navigation arrow rotation by -90deg offset ([881ed75](https://github.com/reymooy27/infinite/commit/881ed75dea65a5ec294060dc07a2f85e14529cec))
* correct WebSocket URL construction in registry ([603775e](https://github.com/reymooy27/infinite/commit/603775ec364069f77cdce69ba5cc35e9b9a4926d))
* create browser temp dir ([0478cb7](https://github.com/reymooy27/infinite/commit/0478cb7b281abd42e2d8c71577a47f9223e13688))
* cross-origin WS auth via /api/ws-token endpoint ([852aedb](https://github.com/reymooy27/infinite/commit/852aedb4236825d7cdc986c313573b40f0697dff))
* defer terminal fit.fit() after layout resolves ([0ec7bfa](https://github.com/reymooy27/infinite/commit/0ec7bfa6a376bc396a59ed0fa3dec23ddd2c575d))
* **dev-browser:** allow direct localhost access when no SSH connection ([91a1e4a](https://github.com/reymooy27/infinite/commit/91a1e4af51a87760f562d4a1e534b7a5ae0797c9))
* **dev-browser:** avoid chrome security error from about:blank iframe ([6c5ec37](https://github.com/reymooy27/infinite/commit/6c5ec3729c8ae47b04a1f5b85c1dca3fd9444c9e))
* disable refetchOnWindowFocus to prevent spurious logouts ([195f391](https://github.com/reymooy27/infinite/commit/195f3913d0e570916c1476fd8126a8827f952e3c))
* dock layout reorder, remove minimizewd window row ([f037455](https://github.com/reymooy27/infinite/commit/f0374559d32f583ee7c293e19cc162afd4960131))
* docker server build use node22-slim for better-sqlite3 prebuilt ([ed61895](https://github.com/reymooy27/infinite/commit/ed6189569806bc40d6dfc927b6d93028617b7440))
* drop redundant Prisma client copy in postinstall ([03a49ae](https://github.com/reymooy27/infinite/commit/03a49ae8b4346af2ccab886fd86fed58669aa010))
* enable touch terminal scroll ([29889df](https://github.com/reymooy27/infinite/commit/29889df93bd5d83be3bee43dd00dc451d9839b53))
* ensure canvasTransform.current is set on mount before wrapper ready ([670b4e8](https://github.com/reymooy27/infinite/commit/670b4e821921b903a57959029b7d7896e132caf2))
* express 5 wildcard route syntax in dev-browser ([6406ff2](https://github.com/reymooy27/infinite/commit/6406ff2b2a4ee1fe633cc2ae1f7cd68e4a33d48d))
* **file-explorer:** filter nested files recursively across cached subfolders ([a2953c0](https://github.com/reymooy27/infinite/commit/a2953c00c2171b0bbbad145913de824e1ec0b393))
* fixed minimum height for diff section (450px) ([289ae1c](https://github.com/reymooy27/infinite/commit/289ae1cf911079729ec3e6ecd57150a49950a08f))
* fly.toml health check format, gitignore server/prisma ([dd149e5](https://github.com/reymooy27/infinite/commit/dd149e5624e84fc4cf4b1ccd1d9919c819c68338))
* focus mode coding agent opens immediately ([d841e66](https://github.com/reymooy27/infinite/commit/d841e668f8db1a97965b680e031641403d580bc5))
* focus project viewport ([c3e1c41](https://github.com/reymooy27/infinite/commit/c3e1c41b3ab9a0730bfb91d3fd21259de137eecb))
* **focus:** move next terminal button ([39716fc](https://github.com/reymooy27/infinite/commit/39716fc3535f7ee9f77f94135723bfd755b9a1bb))
* **focus:** move window list to dropdown ([e0a0b4b](https://github.com/reymooy27/infinite/commit/e0a0b4b7487839b8f10b7900de519203ebd1ab80))
* **focus:** show all ssh windows ([7fa5c2a](https://github.com/reymooy27/infinite/commit/7fa5c2a121dc60ccb3d47733f7f67f087a3cdf47))
* force canvas re-creation on mount and WS connect ([9a80983](https://github.com/reymooy27/infinite/commit/9a80983f6f0e08f1352b7c2b157d9c32629a3abc))
* force IPv4 for Supabase database connections ([244ee16](https://github.com/reymooy27/infinite/commit/244ee162242750ce850b6ccf52be60e96f57b42b))
* force public relay tunnel urls ([205d575](https://github.com/reymooy27/infinite/commit/205d575f7819b32a66a5947a0a6bd70b59dd8ec5))
* harden terminal scroll sync ([70a8bb4](https://github.com/reymooy27/infinite/commit/70a8bb4f9acbb036927a3c2637e3f1cfdc050356))
* honor shortcut toggle ([7a7cd37](https://github.com/reymooy27/infinite/commit/7a7cd37afff0b3607f1fabe98a41f355e1517b95))
* host networking so docker can reach 9router and backend ([af885c1](https://github.com/reymooy27/infinite/commit/af885c128a0cfd7bcf4857fcef62831fa8c51227))
* hydration mismatch from localStorage in useState initializer ([556dea5](https://github.com/reymooy27/infinite/commit/556dea5f5db2a16a98e19f71ed2745b184b415cd))
* improve mobile tmux clipboard ([b9817c8](https://github.com/reymooy27/infinite/commit/b9817c87e4b05ba7e9f5938d2927766b9b300256))
* improve translator console log proxy and remove emoji filter ([16d7ee8](https://github.com/reymooy27/infinite/commit/16d7ee8c5fa46ab58efd05630a618986a10d676c))
* install chromium in server ([8049397](https://github.com/reymooy27/infinite/commit/80493974a13ad99d5040386335919bfd96175c00))
* keep iframe route in dev browser ([07871d7](https://github.com/reymooy27/infinite/commit/07871d74c7c89d96bd05b194f0f9a7adfbe125c0))
* keep ssh sessions alive ([fb0f6e7](https://github.com/reymooy27/infinite/commit/fb0f6e7dfc21e0af48987f0b363ffd5330e63416))
* let ResizeObserver drive terminal fit instead of calling prematurely ([3d3c20d](https://github.com/reymooy27/infinite/commit/3d3c20daf9103331d195989509ea56e17d01b8fa))
* merge middleware into proxy.ts (Next.js 16 compat) ([99dea5e](https://github.com/reymooy27/infinite/commit/99dea5e64173f8b69d2c7a87336c88484082f15b))
* merge usage panels ([aa16ce9](https://github.com/reymooy27/infinite/commit/aa16ce93054a5cd78617ad70ec3dd8464da8c46c))
* mobile z-index layering & long-press text selection in code editor ([374c7fa](https://github.com/reymooy27/infinite/commit/374c7fa394162f963cd5ed4374e5c4a5c9993697))
* move autoCommand to ws.onopen with 2s delay ([e047605](https://github.com/reymooy27/infinite/commit/e04760535c87162938e99dd814449fef52c845b4))
* **nav:** stabilize window selector ([66dbc73](https://github.com/reymooy27/infinite/commit/66dbc738a7f82b9de61062bf166a8adbeba16fc5))
* new windows placed at viewport center, auto-focus on creation, canvas not locked on focus ([f97839b](https://github.com/reymooy27/infinite/commit/f97839b6eaef97a539a3eb391e02c3916022cb71))
* normalize canvas transform coords ([d52f6f5](https://github.com/reymooy27/infinite/commit/d52f6f5703ac616dbae5efcb6827c55dedf07f96))
* only send autoCommand to first tab in focus mode ([5758b9c](https://github.com/reymooy27/infinite/commit/5758b9cce82cdaca8a095fd502421571985d8a8c))
* pass SSH context to canvas Git ([7a8e98b](https://github.com/reymooy27/infinite/commit/7a8e98bb226645b359a21c53a9b8beafcec3c2e0))
* persist dev browser route ([4290909](https://github.com/reymooy27/infinite/commit/429090990806c10abcf31140c0239a8e4963de9d))
* persist terminal reconnects ([044a98b](https://github.com/reymooy27/infinite/commit/044a98bd854f6bf0d1ff90e9a7ba306d939e3adb))
* preserve autoCommand metadata when placing SSH window ([d51a2cd](https://github.com/reymooy27/infinite/commit/d51a2cde9ab9cb208c3cbed23bf52899de1b3133))
* preserve focus window on exit ([54af970](https://github.com/reymooy27/infinite/commit/54af970904480e4dcd3f29470bd4b1f73ff14605))
* preserve zoom level when exiting focus mode ([68a6ced](https://github.com/reymooy27/infinite/commit/68a6ced903332787194d6af445bcffdcd3c6151f))
* prevent applyInitialTransform from overriding focus exit position ([48af612](https://github.com/reymooy27/infinite/commit/48af6123ed2db43150ac7f6a76126e4b94293c1c))
* prevent autoCommand from being sent multiple times ([ee3d0b4](https://github.com/reymooy27/infinite/commit/ee3d0b4391e63edfac8949f0dc899dea92e573fa))
* prevent double-send of Ctrl+W to terminal ([f0079ce](https://github.com/reymooy27/infinite/commit/f0079cee514fce4e5e72f3ff19a6a7225a752854))
* prevent middle-click paste on terminal and inputs ([f323ee1](https://github.com/reymooy27/infinite/commit/f323ee116982fd92cbda9407141b13f35f4a0f93))
* **projects:** use remote folder browser ([cf738b5](https://github.com/reymooy27/infinite/commit/cf738b562e84d9f604d61f42ad94fdaa66ffb9e5))
* proxy Docker API through Next to avoid CORS ([8353d41](https://github.com/reymooy27/infinite/commit/8353d41faf6ab04f9c3b98d2c61f03dc0c8b40b9))
* proxy target 7891 is server port, not agent ([ed49739](https://github.com/reymooy27/infinite/commit/ed49739b0277bc3229c752924a5ef7faedf8d0d0))
* proxy terminal localhost links ([01bde53](https://github.com/reymooy27/infinite/commit/01bde53d7004b6718210817dd64dc31a572a255f))
* proxy tunnel requests ([6bd2ce7](https://github.com/reymooy27/infinite/commit/6bd2ce73753345a99c4c1747ae9a9d7f19d3a84d))
* random string input from raw ws data in catch block ([81d7ba9](https://github.com/reymooy27/infinite/commit/81d7ba910db43cf3e2cc156422a00a817006720f))
* read git status over ssh ([5d05d86](https://github.com/reymooy27/infinite/commit/5d05d865985fc2cba0af392d3964d1df51b3e661))
* reduce lint baseline ([fbc788b](https://github.com/reymooy27/infinite/commit/fbc788be3e8649ab6e7058fdf0fdb4e278a4c5e9))
* refresh blank terminals ([d804e8f](https://github.com/reymooy27/infinite/commit/d804e8f4707ea60f835c95b39d384ca95ac36a9a))
* remove close button from focus mode top bar ([940f521](https://github.com/reymooy27/infinite/commit/940f521fa40bd8bde2c39fb3d73d5a54068d811c))
* remove coding agent implementation ([183127d](https://github.com/reymooy27/infinite/commit/183127d97d195d13bc2d4cf347e258f9a0f4be55))
* remove duplicate declarations in server/index.ts ([c4c0c45](https://github.com/reymooy27/infinite/commit/c4c0c451458780071ca1551bfe6c862c946ac2ab))
* remove mobile warning banner ([e9f7ba9](https://github.com/reymooy27/infinite/commit/e9f7ba9d1225467048579dae416de68f57284c66))
* remove stale Next.js references after Vite migration ([074b88f](https://github.com/reymooy27/infinite/commit/074b88ffadf521154181d631365aae280fbfda29))
* remove tmux settings row ([717bff7](https://github.com/reymooy27/infinite/commit/717bff7d205613b2ed47e427ac3bb5b49791edd0))
* remove touch select overlay ([2178652](https://github.com/reymooy27/infinite/commit/2178652ba4b78daed303fb67a909af9f5f52ef14))
* remove unsupported mode insensitive on sqlite ai-provider ([c5f3554](https://github.com/reymooy27/infinite/commit/c5f355467cd8b9f4c90d2a8f865a6277ba3e822b))
* remove User FK constraints from schema, fix connection creation ([bfdd6ff](https://github.com/reymooy27/infinite/commit/bfdd6ff0a14d68fa6c2aadf23ef1f0254b9d9047))
* reset git panel state on switch ([7d1318f](https://github.com/reymooy27/infinite/commit/7d1318fd24b9a6df918ba3664b3816c8ae7f2db7))
* responsive commit details view for mobile ([01fabf8](https://github.com/reymooy27/infinite/commit/01fabf82bd451092826ce2997a79690ae5b32a15))
* restore canvas focus target ([a8ca1d5](https://github.com/reymooy27/infinite/commit/a8ca1d5c35690059d19a207be8cd8dfd4fa7e014))
* restore focus+center for window manager and navigation ([e0b9511](https://github.com/reymooy27/infinite/commit/e0b951110362822042ee2a980b3a89b44f09aead))
* restore project switcher behavior ([3011738](https://github.com/reymooy27/infinite/commit/30117385bdaa8b163951dabd29a23768ef8826e0))
* restore terminal focus ([047c9b1](https://github.com/reymooy27/infinite/commit/047c9b16be634de03d230e19e4ab6141342b1318))
* retry terminal fit.fit() until container has non-zero dimensions ([3bbf792](https://github.com/reymooy27/infinite/commit/3bbf7921ba839694a36f8261887901de2e2ad4b0))
* return relative tunnel urls ([395eb4b](https://github.com/reymooy27/infinite/commit/395eb4b8508cac72056e14ea1aa4098ff847c892))
* rewrite terminal localhost host ([7f6b082](https://github.com/reymooy27/infinite/commit/7f6b082c7108acf691062b09a81b337671cd2a9f))
* robust docker output parsing, drop pty ([ae6ff98](https://github.com/reymooy27/infinite/commit/ae6ff982acaa0647e0442535dfeec06c7aa9c6d2))
* serialize terminal attaches ([bbf9075](https://github.com/reymooy27/infinite/commit/bbf907509280c2dbb034a90ca2e06027aae3540d))
* set ssh project cwd ([043cde4](https://github.com/reymooy27/infinite/commit/043cde44fbe39d56921c93403dcc592bddfb863b))
* settings panel now scrollable ([340458c](https://github.com/reymooy27/infinite/commit/340458cf6c9536d8fd7bd5917160c2a0999d87c2))
* shortcut drawer floats at bottom of viewport outside terminal ([3e8878a](https://github.com/reymooy27/infinite/commit/3e8878a75438188ec6471433b5ed99dd8b0b2787))
* shortcut drawer floats below terminal window using portal ([c08c6bc](https://github.com/reymooy27/infinite/commit/c08c6bc5d1c1a5194cc044a11cd0db040cbc4648))
* shortcut drawer follows window when dragged ([2709bfe](https://github.com/reymooy27/infinite/commit/2709bfe1739578ad7c77bc42fcbe6d26a0a3390f))
* shortcut drawer no longer covers QuickBar and resize handles ([9875a9a](https://github.com/reymooy27/infinite/commit/9875a9a94b39570ff05afcd3f5744137adb6587b))
* shortcut drawer opens downward below QuickBar ([32c996a](https://github.com/reymooy27/infinite/commit/32c996ac6034212538b413e9b0281d1ccf2c2f58))
* shortcut drawer z-index above system overlays ([5566402](https://github.com/reymooy27/infinite/commit/55664020bc4d892ab4592294183ad47f67819707))
* shortcut UI no longer covers resize handle or desktop shortcuts ([f6beaa9](https://github.com/reymooy27/infinite/commit/f6beaa9b924061ac82b9c15eaa3f71ce8a48ee31))
* show correct commit file diff when clicking file in commit details ([a18ebe1](https://github.com/reymooy27/infinite/commit/a18ebe13e4c471d12da99ad9e3eb4d7af35a4e17))
* show usage model names ([1c59829](https://github.com/reymooy27/infinite/commit/1c598299795826c730f112cc3cea7af5393802e8))
* **sidebar:** align and dismiss desktop menu ([7790223](https://github.com/reymooy27/infinite/commit/7790223d7036e54e5680b5d069ed2da8c302adc2))
* **sidebar:** increase desktop modal offset ([b6a36da](https://github.com/reymooy27/infinite/commit/b6a36dabdd5041bed9ddc3aeaa64e00e045d2566))
* **sidebar:** move desktop modal lower ([3169bd1](https://github.com/reymooy27/infinite/commit/3169bd1e0f9bd7de53aa629c11c319393990890a))
* skip beforeunload alert in dev mode ([4fc9c60](https://github.com/reymooy27/infinite/commit/4fc9c607f52c32980b7088fb011d7cd1d62153d0))
* soften terminal selection fill ([ae031ab](https://github.com/reymooy27/infinite/commit/ae031abcf8cefc14afc0efcab7d3ea70fe1f762e))
* SSH terminal keepalive and reconnect buffer preservation ([4ef4b9c](https://github.com/reymooy27/infinite/commit/4ef4b9c6597033489b9095023a3db0304ade411d))
* SSH WS keepalive ping every 20s, reconnect on tab focus if stale ([1c9a26f](https://github.com/reymooy27/infinite/commit/1c9a26fc2353a1f7bd0b31e737a03d19367c0d49))
* **ssh:** avoid smooth scroll on resize ([250047e](https://github.com/reymooy27/infinite/commit/250047eed7af06a93e02d876678756ac57b07bb0))
* **ssh:** clear startup cwd output ([2585734](https://github.com/reymooy27/infinite/commit/2585734cca465db6c08f70c694d7a99eefd1b47a))
* **ssh:** enable tmux set-titles so terminal titles reach the browser ([4e5705a](https://github.com/reymooy27/infinite/commit/4e5705a82120fb4e1b37c57048b16a2150c22ee1))
* **ssh:** guard clipboard.writeText for non-secure contexts ([e4f9495](https://github.com/reymooy27/infinite/commit/e4f9495bd76a8a00615d63eaf63e0592051583c1))
* **ssh:** hide startup cwd command ([357e081](https://github.com/reymooy27/infinite/commit/357e081e0f0425398c12fd02a67c60e3a5840ec9))
* **ssh:** keep terminal above keyboard ([3e89a2f](https://github.com/reymooy27/infinite/commit/3e89a2f1e9e0bfe12660bfec4f6c1ffee98c1560))
* **ssh:** keep viewport on resize ([88651b5](https://github.com/reymooy27/infinite/commit/88651b5606eba65d0c38133b855fbbaeac8cbc00))
* **ssh:** preserve terminal viewport state ([acacc42](https://github.com/reymooy27/infinite/commit/acacc429bbf8c92b3e0ab04f90bddbe5d580e0ee))
* **ssh:** prevent autoCommand re-send on reconnect ([aec4872](https://github.com/reymooy27/infinite/commit/aec48725d7d1b82753329c29bdb803ebad15c82b))
* **ssh:** reconnect stale terminal sessions ([f268f4b](https://github.com/reymooy27/infinite/commit/f268f4b05b1a694f81c9612d172969bdbc4e1939))
* **ssh:** reduce resize scroll jitter ([d9f87d1](https://github.com/reymooy27/infinite/commit/d9f87d1a047b15fc474c2e4efbd777826ffb4803))
* **ssh:** restore replay and local buffer for session persistence ([4a6e3aa](https://github.com/reymooy27/infinite/commit/4a6e3aae7d91925bbb069d81d449b984460b28f4))
* stabilize browser backend ([d72cac9](https://github.com/reymooy27/infinite/commit/d72cac927e74e177e78eab6d80a0609b31148021))
* stabilize canvas positioning ([e83df25](https://github.com/reymooy27/infinite/commit/e83df2569c5a98fa6d20d25fcd2aed682deca7c1))
* stabilize ssh pane ([d72b65f](https://github.com/reymooy27/infinite/commit/d72b65f7a5742622be31b3da796a1ac40bc74400))
* stabilize terminal scroll ([3216544](https://github.com/reymooy27/infinite/commit/32165448fee57bf0487f330db8ecb3c8d1ad5aa2))
* stacked commit details layout + fix file diff loading ([2d5de75](https://github.com/reymooy27/infinite/commit/2d5de75d80e80ea91e43032c882eadea978de6ff))
* **state:** stop focus mode update loop ([7311807](https://github.com/reymooy27/infinite/commit/7311807db7055644fadef258f24588b194773e96))
* stop auto-centering viewport on every focus change ([6b1f6b7](https://github.com/reymooy27/infinite/commit/6b1f6b757fdfc5636b772779db4ffe01923dc26e))
* stop terminal replay jitter ([9987fb0](https://github.com/reymooy27/infinite/commit/9987fb06003273406d7698e37da93c9dc26c58ae))
* strip protocol from SSH host input before validation ([7424515](https://github.com/reymooy27/infinite/commit/74245151f526dfedb6fbc560e0deb94496c1053f))
* switch to JWT session strategy, add tmux window list shortcut ([2948939](https://github.com/reymooy27/infinite/commit/294893991139c923f326f93c3c255bbf92f13baa))
* **switcher:** link usage widget ([0c42511](https://github.com/reymooy27/infinite/commit/0c42511a71ae99aef2f5824f6d7da1a757a881c1))
* **switcher:** rebalance mobile dropdown ([4efa7e1](https://github.com/reymooy27/infinite/commit/4efa7e19cd2d3cc09edc073d92a35fabafa3e0f9))
* **switcher:** restore usage recap ([89777fb](https://github.com/reymooy27/infinite/commit/89777fb547a686751c1de66c38291716c029bd2e))
* **switcher:** trim mobile usage footer ([c8e50f5](https://github.com/reymooy27/infinite/commit/c8e50f5868e819efa0176199c318f64bb904b479))
* sync git panel with terminal cwd ([8cc5969](https://github.com/reymooy27/infinite/commit/8cc5969a83cda6f9e34572b8ea676731394fb17c))
* sync server usage periods with client ([859f97e](https://github.com/reymooy27/infinite/commit/859f97e8916013ed15d8e4c72c03f2289255efef))
* terminal scroll buttons send Page Up/Down keys ([8e3e595](https://github.com/reymooy27/infinite/commit/8e3e5954b7c50e98f5e891dbdd4a01c062d80dcf))
* **terminal:** gate mobile bottom inset ([a35f157](https://github.com/reymooy27/infinite/commit/a35f157469360bf742050ff0e9c5e4034b01de77))
* **terminal:** keep keyboard inset in focus mode ([46e307e](https://github.com/reymooy27/infinite/commit/46e307e81ad85a4aa2ed8a559759ae9aae2db9dc))
* **terminal:** remove inverted ! in custom key handler ([d4221d4](https://github.com/reymooy27/infinite/commit/d4221d4a4057001ed607d44b9fd42cb1ebb6f776))
* **terminal:** stabilize focus scroll ([31b2e78](https://github.com/reymooy27/infinite/commit/31b2e785affa57d653f96b969469b63e0fd3bd9a))
* track autoCommand per tab to prevent duplicate sends ([50bc6e5](https://github.com/reymooy27/infinite/commit/50bc6e58ec59c20a271e6ed5dd03b088d51f4411))
* trap ctrl+w and esc in terminal ([fc2e849](https://github.com/reymooy27/infinite/commit/fc2e8493247d465203596781290a57af393d3f14))
* try both secure and non-secure salt for JWT verification ([65e9ee2](https://github.com/reymooy27/infinite/commit/65e9ee2012874b56ef2b4204020abd6d00b6e896))
* **ui:** remove bad font and UUID crash ([ccb2cc7](https://github.com/reymooy27/infinite/commit/ccb2cc75ef53172097132377070658cad66a844e))
* **ui:** restore modal settings flow ([ff1d3e9](https://github.com/reymooy27/infinite/commit/ff1d3e9dc889669c17bcb86bbc55b95f2f20e03f))
* upload progress stuck due to stale ref rendering ([595019d](https://github.com/reymooy27/infinite/commit/595019dab3adfd91e8a1037e97b8ffcb1c1ff96d))
* **usage:** keep model names visible ([a684a69](https://github.com/reymooy27/infinite/commit/a684a69dc1d0158048285670992a47e0da3d7c83))
* **usage:** widen summary card ([619be68](https://github.com/reymooy27/infinite/commit/619be6870d2db687fb88dde8fe7f30ebacd002e5))
* use 24h time format and correct provider in recent usage ([6695e9b](https://github.com/reymooy27/infinite/commit/6695e9bff0545637af1d008b849fe3831cb91d0f))
* use hostname instead of host to avoid port collision ([f9e1b2b](https://github.com/reymooy27/infinite/commit/f9e1b2bc633813ae337c07ae1928637af272099e))
* use relative API path for Vite proxy instead of hardcoded URL ([bc93bae](https://github.com/reymooy27/infinite/commit/bc93bae78c03c47b3bbb7100b97aecaa15cb7339))
* use tab-separated docker format not table ([9a12b30](https://github.com/reymooy27/infinite/commit/9a12b30eab27ed28c2f3604e3a64002171d5a00a))
* use Tailscale funnel URL for WS server ([3315bf7](https://github.com/reymooy27/infinite/commit/3315bf7d9547434c00e1954934ab52daf461366e))
* vite proxy target port 7891 -&gt; 3000 ([c995f47](https://github.com/reymooy27/infinite/commit/c995f47399e0d5eceb1c9b4bde455b5839453c40))
* **window:** pass scale to Rnd to correct drag offset under zoom; store default dimensions in openApp ([29a240f](https://github.com/reymooy27/infinite/commit/29a240f335260e690686d922d62a2360675ecd6e))
* **window:** shrink resize handles ([6444aeb](https://github.com/reymooy27/infinite/commit/6444aebab9a8a29658b2c8d1459653b56b2ee51f))
* WS auth - support authjs.session-token cookie and query param fallback ([fd98626](https://github.com/reymooy27/infinite/commit/fd98626b7ea4339750089fd29282a5a39fdc6daa))
* **ws:** use same-origin host instead of hardcoded :7891 ([e7b958f](https://github.com/reymooy27/infinite/commit/e7b958f5f1ea9b6d8798538ebc274c3cb06c12bc))
* xterm link click offset and mobile terminal selection ([800c98c](https://github.com/reymooy27/infinite/commit/800c98c3ffe6af9be5b3563ae4c1a08ba9d40794))


### Performance Improvements

* batch browser frames ([b850f84](https://github.com/reymooy27/infinite/commit/b850f8447e73cc7b1c624ead272d4fbf25929069))
* binary WebSocket frames for SSH terminal data path ([532f966](https://github.com/reymooy27/infinite/commit/532f966846da824c31797bcb0b301d9a8e835e79))
* shrink frontend image 1.7GB-&gt;377MB via Next.js standalone output ([c0c33c1](https://github.com/reymooy27/infinite/commit/c0c33c1c4764f2f48af8fbb4287e71eac46d02e1))
* smooth canvas zoom, fix browser page zoom interception ([9906c42](https://github.com/reymooy27/infinite/commit/9906c426dfd3e9c47316bde08d113be2fe9b9ceb))
* speed up browser canvas ([be3f792](https://github.com/reymooy27/infinite/commit/be3f792db15790aea542bd5cd1302aa5bc24248b))


### Reverts

* restore touch selection ([393acbf](https://github.com/reymooy27/infinite/commit/393acbf8259c32781f337d910aafecec5c06e927))

## [1.2.0](https://github.com/reymooy27/infinite/compare/root-v1.1.0...root-v1.2.0) (2026-09-09)


### Features

* add ai commit message generation ([ab3bc06](https://github.com/reymooy27/infinite/commit/ab3bc06a47e489c70e9ff494842216a778dd1e47))
* add api key management ([925e76f](https://github.com/reymooy27/infinite/commit/925e76ff1f966b239e968171de81438cff3a6101))
* add authentication with NextAuth.js v5 ([a9cf572](https://github.com/reymooy27/infinite/commit/a9cf572f2521a5e0046213f1880ff0ead47a7043))
* add browser close/back button confirmation modal ([1234600](https://github.com/reymooy27/infinite/commit/12346006353f54cbac281de5394d3e56312ee34c))
* add bulk file transfer ([c53fd3c](https://github.com/reymooy27/infinite/commit/c53fd3cf91f4cb13d30fcc006946daaa264df7ef))
* Add canvas transform and window focus on drag ([f08ea67](https://github.com/reymooy27/infinite/commit/f08ea6748d53f72455cc6922667ae3a294a83a8c))
* add close window button in focus mode ([87cbeec](https://github.com/reymooy27/infinite/commit/87cbeec4001f5e2a23252d6cbefef687d57693bd))
* add coding agent shortcut to dock ([5b1b48d](https://github.com/reymooy27/infinite/commit/5b1b48d48ec77743f8f0be19fab4796d34955c2a))
* add coding agent shortcut to focus mode ([248cdf4](https://github.com/reymooy27/infinite/commit/248cdf442495f2e5d4faeb8cffefa7d4183b929c))
* add commit file tree to git panel ([746b4f1](https://github.com/reymooy27/infinite/commit/746b4f1b81c3319468fca7f6b745c45f1ac7e771))
* add diff view when clicking git changes ([faebb9e](https://github.com/reymooy27/infinite/commit/faebb9e3424a6af5b23fd0447bf6f7c694660047))
* add Docker Compose setup (frontend + WS server + PostgreSQL) ([4a76d0f](https://github.com/reymooy27/infinite/commit/4a76d0f62bda9d0abf18ef2de5d726cd008edf04))
* add Docker manager window ([04c23a0](https://github.com/reymooy27/infinite/commit/04c23a0eb02f4d3562fc2d172964e10a3623f214))
* add Docker multi-stage setup with nginx frontend ([9712a3c](https://github.com/reymooy27/infinite/commit/9712a3c499f21c0b6af6538984d26dae25c110e7))
* add Fly.io server deployment and connect frontend ([4579026](https://github.com/reymooy27/infinite/commit/4579026a8424de0a15ff23aca42267a5a2da2b80))
* add focus mode (terminal-only UI) ([f9488b3](https://github.com/reymooy27/infinite/commit/f9488b3c31ea522783dc748f42813304d02eef48))
* add focus mode page controls ([58ff31d](https://github.com/reymooy27/infinite/commit/58ff31d056044002c6b5f4afcf163c5232d6146a))
* add folder downloads ([930ff33](https://github.com/reymooy27/infinite/commit/930ff33d0884e4de8942ec34e7d249cf2ccdffe1))
* add fullscreen maximize with resetZoom ([f296e21](https://github.com/reymooy27/infinite/commit/f296e214a4f55b3f959723ae28940fdd99c2cbc3))
* add git action api ([7f0b854](https://github.com/reymooy27/infinite/commit/7f0b8547cc8b56caa3fc5f9ce5f414b8aed858ea))
* add git keyboard workflow ([6a3cb71](https://github.com/reymooy27/infinite/commit/6a3cb717ae50c11b83f3e99923863ed4790b3f96))
* add Git panel to canvas dock ([7dff72f](https://github.com/reymooy27/infinite/commit/7dff72f749ebc59793d7cfb6f4b3be8b9cbd4e8b))
* add git workspace controls ([d700b47](https://github.com/reymooy27/infinite/commit/d700b47fe99d38d791c6930fbc5ea64fa3eed40f))
* add GitHub redirect buttons to git panel ([de1f47f](https://github.com/reymooy27/infinite/commit/de1f47f5bb57eb060b86584a8290ff3582d7383a))
* add loader while coding agent starts ([46ec55e](https://github.com/reymooy27/infinite/commit/46ec55e1dad4d60c679993ad6e86f4532f9696a4))
* add loading skeleton to SSH manager list ([e81106e](https://github.com/reymooy27/infinite/commit/e81106e0a251419e7447e73c9669798729cf51c0))
* add local JetBrains Mono fonts ([013378a](https://github.com/reymooy27/infinite/commit/013378a7a48bdcbf1fb156204a73676ff153fc96))
* add logging to API routes and server ([83e90c2](https://github.com/reymooy27/infinite/commit/83e90c22349f03a8ffc088dc4d48f9e5312db205))
* add Notes app, markdown support, and port changes ([19c5159](https://github.com/reymooy27/infinite/commit/19c515943636e803633524b6fa9e28aeb390e925))
* add PWA support (manifest, service worker, offline caching) ([a71c849](https://github.com/reymooy27/infinite/commit/a71c849768018287b06f2f4a0191f24f53efaaea))
* add SSH terminal, window controls, and connection picker modal ([dfa6eb9](https://github.com/reymooy27/infinite/commit/dfa6eb9271cf52ab8b039dc48a04d389a6a3f1a4))
* add tmux window manager ([ff0e026](https://github.com/reymooy27/infinite/commit/ff0e02682b64cee1dfa8adfcf08031d35bc84354))
* add voice input, mobile UX improvements, and terminal scroll ([ac0a49d](https://github.com/reymooy27/infinite/commit/ac0a49d121a8e89c904fba3a75eeea7a4942083a))
* agent relay for private/Tailscale SSH connections ([23055b1](https://github.com/reymooy27/infinite/commit/23055b119fe6dcd8f3d7e90d110854cea60fb9e9))
* allow drag from buttons, add blue border on drag ([9990d2b](https://github.com/reymooy27/infinite/commit/9990d2b327beb8b698044c30c60b7b855331848e))
* auto-title terminal from OSC 0/2 program titles ([a5a9a1e](https://github.com/reymooy27/infinite/commit/a5a9a1e0a2e7fd10f41ac466ca943cbd6658f492))
* background color setting with body sync ([29d787d](https://github.com/reymooy27/infinite/commit/29d787dd9efa5de283cca2e7eee345aac355c6fc))
* bookmarks API, auth schema, layout multi-user support ([3219389](https://github.com/reymooy27/infinite/commit/3219389f765bd111331e64f74957e525bf3ba409))
* browser stealth mode, mobile keyboard, xterm fixes, maximize resize handles ([c721916](https://github.com/reymooy27/infinite/commit/c7219162f83b49dc2bba1367e70dd3c1949e40af))
* **browser:** add puppeteer-powered browser window ([1bc22ef](https://github.com/reymooy27/infinite/commit/1bc22efa0d391e834205e5e4bfa898e5190fe381))
* **browser:** default to Google search for non-URL input ([c398820](https://github.com/reymooy27/infinite/commit/c398820026dde872404dc19b60dd0088eb45d496))
* **canvas:** add click-to-place window placement with crosshair cursor ([30cf5fe](https://github.com/reymooy27/infinite/commit/30cf5fe2a6bcf4d67a2b8b38de25e53d6f3719ee))
* **canvas:** add Excalidraw-style zoom controls in bottom-left corner ([bb13585](https://github.com/reymooy27/infinite/commit/bb135851f9bab472f04937eaffe027ae86e8d3b2))
* centralize panel state with Zustand stores & add code editor panel ([99e902f](https://github.com/reymooy27/infinite/commit/99e902f2d0737b396325230e3e56b7f88cc1bbfa))
* console off by default, quick access pinning for DevBrowser ([57b6941](https://github.com/reymooy27/infinite/commit/57b69418f7117082c5f7910f3da72a3003d5ed6a))
* customizable QuickBar buttons in terminal settings ([a2de1f3](https://github.com/reymooy27/infinite/commit/a2de1f365d98a6f3bce8be17a001e8f307f9256b))
* dedicated /login page, redirect unauthenticated users, extend session to 30 days ([6669724](https://github.com/reymooy27/infinite/commit/666972492c71e4dcaf0706f23b8d9615fa57365e))
* default zoom 10%, center on topmost window on load ([112b712](https://github.com/reymooy27/infinite/commit/112b7124f687dd27d939a83fdf8f114f0b65cdc6))
* dock with focus button, mobile-friendly drag, and window double-click focus ([b2f16ea](https://github.com/reymooy27/infinite/commit/b2f16eaa8f0386bd7ef0f635b062c3c36d001513))
* **dock:** merge browser launchers ([eb4a1f6](https://github.com/reymooy27/infinite/commit/eb4a1f6d48cbf0c5ccb04b7ea1337ab4bc67cd20))
* **focus-mode:** add j/k navigation with scroll-follow and Ctrl+Shift+K refresh ([75caec8](https://github.com/reymooy27/infinite/commit/75caec8b7ed3211e5fdeb46f33ccb2174cbf7971))
* **focus:** add git changes sidebar ([9813dd0](https://github.com/reymooy27/infinite/commit/9813dd0950de3cda5ab4cd4bc3f755c4c129c0ac))
* global file transfer via /ws/sftp endpoint ([abb3e0e](https://github.com/reymooy27/infinite/commit/abb3e0e27145ce27b94ce9fb358138d11a57f8b4))
* implement persistence, mobile optimizations, and startup scripts ([7c84823](https://github.com/reymooy27/infinite/commit/7c84823f91df6bb00113ec1b919f0965245bde43))
* improve api key ui ([6317521](https://github.com/reymooy27/infinite/commit/63175215f779cb49ea8649911993f1cbea37e06e))
* improve ssh connection flows ([4416b87](https://github.com/reymooy27/infinite/commit/4416b8790847dce7e71cf396dd488dda8fa4e57b))
* increase pinch zoom sensitivity (step 2→5) ([7dca7fa](https://github.com/reymooy27/infinite/commit/7dca7faf2d4aa8b5b268976a9f676d0cf39e4e24))
* initialize infinite canvas spatial UI dev tool ([4310134](https://github.com/reymooy27/infinite/commit/4310134581d3d360be6548fe3c6724bcd97c2d88))
* lucide icons, dev browser console, SSH shortcuts, bottom sheet, resize persistence ([94227c4](https://github.com/reymooy27/infinite/commit/94227c4273a5a643cba0442d908b11d924eb6941))
* make coding agent button larger and below new tab ([7578b64](https://github.com/reymooy27/infinite/commit/7578b6409a974ebc3ed43875706cb9fb476fb8cc))
* make dock draggable on mobile ([60637a1](https://github.com/reymooy27/infinite/commit/60637a18d4cfdce8c9f67975525103d28c57525a))
* manual load button instead of auto-fetch providers ([a679a49](https://github.com/reymooy27/infinite/commit/a679a49cd84c44d956717a7ff8e2ea3524aee81e))
* migrate database from Postgres to SQLite ([1b8ac35](https://github.com/reymooy27/infinite/commit/1b8ac354e1f65cccd0d516215c1eeca70b577678))
* migrate Next.js APIs to Express backend, switch to Vite ([94adbe1](https://github.com/reymooy27/infinite/commit/94adbe15ff51675365703445d2c091fbc3fdc506))
* mobile optimized, add script tunnel ([f6774bc](https://github.com/reymooy27/infinite/commit/f6774bc0c0459a011c0b5c7c695b066311550a03))
* mobile UX improvements, file search, and keyboard shortcuts ([4fdb3a3](https://github.com/reymooy27/infinite/commit/4fdb3a35b76e789c6e235a6bc2c79b7b1931331e))
* mobile-friendly shortcut UI with QuickBar and swipeable drawer ([ff3bd2b](https://github.com/reymooy27/infinite/commit/ff3bd2baed521b7020b1c6ae747c3f8bd56dfb22))
* **mobile:** add responsive layout for dock, sidebar, and windows ([c7e3572](https://github.com/reymooy27/infinite/commit/c7e3572d59fb30347cefdbaf9fc2c125126b11f2))
* **mobile:** raise terminal above keyboard in focus mode ([f3060f5](https://github.com/reymooy27/infinite/commit/f3060f51733e26db9b5c3990e994eff50b0e2f76))
* move coding agent shortcut to tab panel in focus mode ([a462ba8](https://github.com/reymooy27/infinite/commit/a462ba8a651421520e91e18e63dc10851c2c52c2))
* navigation indicator above dock points to nearest window when viewport is blank ([c2054dc](https://github.com/reymooy27/infinite/commit/c2054dc075824e6492f8588082e07941a5748977))
* open terminal links externally ([bec7931](https://github.com/reymooy27/infinite/commit/bec7931d5e86ff296280e82b9a72c0b04baeb035))
* open terminal links in Dev Browser instead of new tab ([e107867](https://github.com/reymooy27/infinite/commit/e107867790ba2a9b42689f41d0a6d6eaa3f13991))
* open transfers in canvas windows ([6120879](https://github.com/reymooy27/infinite/commit/6120879402d9e24ccdff6a139a3fcf3b29e1686e))
* persist ai keys ([d11ea3c](https://github.com/reymooy27/infinite/commit/d11ea3c96893e4de2ee79e597098145ae7ca03a2))
* **projects:** add file and folder pickers ([c2be0c4](https://github.com/reymooy27/infinite/commit/c2be0c428a9bf7c42c691333ac187448c7310a3e))
* **projects:** sort switcher by recent open ([d986cc6](https://github.com/reymooy27/infinite/commit/d986cc61c548c712b326fb68f8333e703267621e))
* **push:** web push notifications that survive a closed tab ([ed34fb8](https://github.com/reymooy27/infinite/commit/ed34fb81adcd26f62f312d51af79019bce77e147))
* remove API key management feature ([1d6092d](https://github.com/reymooy27/infinite/commit/1d6092dbe82b07d3ba40c45803031d00389c51c1))
* remove OAuth login, switch to local-only mode (no userId required) ([b587c42](https://github.com/reymooy27/infinite/commit/b587c42189963ff0e2cc2f64f0c251f4260defde))
* remove quick bar slot limit and add default terminal shortcuts ([723e648](https://github.com/reymooy27/infinite/commit/723e6480e8af2be527e8a61f448b9decf1429a63))
* render git changes as tree ([4e53bc5](https://github.com/reymooy27/infinite/commit/4e53bc54cb00de8c4b09a193a15e384b95a1c54f))
* replace dock icons with lucide-react icons, add browser to dock ([9d37cb2](https://github.com/reymooy27/infinite/commit/9d37cb21ed8136d0801f073031e23115c21f2624))
* restore browser/puppeteer support on server ([83015e1](https://github.com/reymooy27/infinite/commit/83015e1cbd4d86ec1ff1b83256de0b5cfc063bae))
* set default canvas zoom to 50% ([6efe7cb](https://github.com/reymooy27/infinite/commit/6efe7cb86a88c230dfd5714b58a8b494e25835ab))
* **settings:** unify terminal and tmux shortcut selection in quick bar ([f7f9ea9](https://github.com/reymooy27/infinite/commit/f7f9ea9d8b780f64ccc82ee70e5fc1d61bc5cfe0))
* show commit diff on history item click ([cb8ae6f](https://github.com/reymooy27/infinite/commit/cb8ae6fc589c2f06398c0884cdadb90618a9a3b5))
* show Docker Manager in focus mode ([bd9614d](https://github.com/reymooy27/infinite/commit/bd9614d8e8a21e7d5754a627598cfca638b58dd5))
* split ai providers and keys into separate models ([13943b8](https://github.com/reymooy27/infinite/commit/13943b8f9a7c7bd30f08a64c043769e2f27fb2bc))
* SSH local tunnels, remote localhost in DevBrowser, settings panel ([b06af5d](https://github.com/reymooy27/infinite/commit/b06af5d8d6dadfa1e4b48ffd67a8c095f23b954b))
* **ssh:** add next terminal switcher ([c204752](https://github.com/reymooy27/infinite/commit/c2047529274edfd19be74e94fc4f074fef295c32))
* **ssh:** auto-kill tmux session on terminal window/tab close ([af92828](https://github.com/reymooy27/infinite/commit/af92828802e22e081b0aff7cd3f4a96b328c06c4))
* **ssh:** cycle next across terminals ([ec7f3f0](https://github.com/reymooy27/infinite/commit/ec7f3f0cca2445f89d3c052611c04cb619d97415))
* **ssh:** push terminal above mobile keyboard ([a9dea93](https://github.com/reymooy27/infinite/commit/a9dea93e7d8295d2052d409cc7bcf906a249d9e5))
* **switcher:** show recent requests ([68ae925](https://github.com/reymooy27/infinite/commit/68ae925f02fa7747ef801c45fce6e65f3a639633))
* **sysmon:** btop-style system monitor over SSH ([7a8d3a2](https://github.com/reymooy27/infinite/commit/7a8d3a257baa4e4c79d72181e4fd1a1a2ffbb3f8))
* terminal font size setting (8-24px) ([fc7c1e8](https://github.com/reymooy27/infinite/commit/fc7c1e8d18cf0db8420c6c6c3afec579cf5ed3e0))
* **terminal:** hide bootstrap from screen and shell history ([b1cb571](https://github.com/reymooy27/infinite/commit/b1cb571fb28211af7a0ec608add61c8b7aa7923d))
* **terminal:** OS notification on terminal bell ([afe9d18](https://github.com/reymooy27/infinite/commit/afe9d1890e849baa17bac5e5101d318f5a1a1227))
* test ai provider keys ([f681133](https://github.com/reymooy27/infinite/commit/f681133bab5ed3bc96ad48ec60006a56a78d4453))
* unify file transfer modes ([b157d01](https://github.com/reymooy27/infinite/commit/b157d01ab6155ba31be5ed6bc154a3e546d18637))
* **usage-panel:** add Error Log section for 9router request errors ([7cdfc12](https://github.com/reymooy27/infinite/commit/7cdfc1240789fc3eb8f6b47ac1dc0014227b6852))
* **usage:** add 9router usage viewer ([f5858de](https://github.com/reymooy27/infinite/commit/f5858deb2d521f251928069b7c91299279e04101))
* **usage:** add switcher recap ([b2d0411](https://github.com/reymooy27/infinite/commit/b2d041158b8630a5cbe8b9dc09c04a7156e5bd04))
* VS Code-like editor with Monaco (syntax highlight, autocomplete, git diff) ([2305ca6](https://github.com/reymooy27/infinite/commit/2305ca629cd6473f883639a99332547f27a275ae))
* window manager dock menu, rename windows, fix xterm-256color ([cf70e8f](https://github.com/reymooy27/infinite/commit/cf70e8f699dd52427b1895a501da4febc2546b84))


### Bug Fixes

* add --host 0.0.0.0 to vite dev server ([9cf3c69](https://github.com/reymooy27/infinite/commit/9cf3c6950e79467c5bc8d239e5b278217650b658))
* add loading skeleton to AgentPanel ([e900855](https://github.com/reymooy27/infinite/commit/e900855a97014eead598d5bfb999fcf6254ebd53))
* add loading skeleton to SSH connection picker modal ([4372331](https://github.com/reymooy27/infinite/commit/43723311c9e01753ad600e40a776a70ecd73ab17))
* add tmux focus mode ([5c88fde](https://github.com/reymooy27/infinite/commit/5c88fdeb813294696d27d5201b22e4d338492471))
* agent install command points to local node script ([dfbf7b7](https://github.com/reymooy27/infinite/commit/dfbf7b7d62d3211f78ab9aff89ce35c54974c243))
* allow pull-to-refresh on login screen ([b44dd57](https://github.com/reymooy27/infinite/commit/b44dd573c9eaa61b1196ce599a41851a015686cf))
* allow wss://*.ts.net in CSP connect-src ([72e9c3c](https://github.com/reymooy27/infinite/commit/72e9c3c0ef02dea4874c39718ebc899581ac5841))
* block auxclick instead of mousedown for terminal ([8a183ff](https://github.com/reymooy27/infinite/commit/8a183ff8cfbc191de91b0e8d37741c2bb19ab78c))
* broken recent usage styling in project switcher modal ([02d46a7](https://github.com/reymooy27/infinite/commit/02d46a7c1838895fdcffdacdfb6d6c1739d12b5c))
* browser http and perf ([d73d7cd](https://github.com/reymooy27/infinite/commit/d73d7cd42f2842c03279054c57c8b7f31c8c8332))
* **browser:** close idle chromium ([066ae0b](https://github.com/reymooy27/infinite/commit/066ae0bd203d3a58a44112ed4427d7843c1e0342))
* **canvas:** recenter windows after focus mode ([560ac82](https://github.com/reymooy27/infinite/commit/560ac82adc30d266343b35d3946e1b67a28f863c))
* **canvas:** restore viewport after focus mode ([e893615](https://github.com/reymooy27/infinite/commit/e8936159c2227b5931c54b55878d50e7b6adb4e9))
* close SSH window when closing its last tab ([beb3ec9](https://github.com/reymooy27/infinite/commit/beb3ec9ccb60743a06552d3a41e71ffd6395c244))
* coding agent connection and autoCommand timing ([61d05c2](https://github.com/reymooy27/infinite/commit/61d05c2e1153517069b3c42d086cf4ea14fedca1))
* compact git panel layout ([7b1e8b7](https://github.com/reymooy27/infinite/commit/7b1e8b7febd407db52f641dad85864c40941aa7d))
* correct navigation arrow rotation by -90deg offset ([881ed75](https://github.com/reymooy27/infinite/commit/881ed75dea65a5ec294060dc07a2f85e14529cec))
* correct WebSocket URL construction in registry ([603775e](https://github.com/reymooy27/infinite/commit/603775ec364069f77cdce69ba5cc35e9b9a4926d))
* create browser temp dir ([0478cb7](https://github.com/reymooy27/infinite/commit/0478cb7b281abd42e2d8c71577a47f9223e13688))
* cross-origin WS auth via /api/ws-token endpoint ([852aedb](https://github.com/reymooy27/infinite/commit/852aedb4236825d7cdc986c313573b40f0697dff))
* defer terminal fit.fit() after layout resolves ([0ec7bfa](https://github.com/reymooy27/infinite/commit/0ec7bfa6a376bc396a59ed0fa3dec23ddd2c575d))
* **dev-browser:** allow direct localhost access when no SSH connection ([91a1e4a](https://github.com/reymooy27/infinite/commit/91a1e4af51a87760f562d4a1e534b7a5ae0797c9))
* **dev-browser:** avoid chrome security error from about:blank iframe ([6c5ec37](https://github.com/reymooy27/infinite/commit/6c5ec3729c8ae47b04a1f5b85c1dca3fd9444c9e))
* disable refetchOnWindowFocus to prevent spurious logouts ([195f391](https://github.com/reymooy27/infinite/commit/195f3913d0e570916c1476fd8126a8827f952e3c))
* dock layout reorder, remove minimizewd window row ([f037455](https://github.com/reymooy27/infinite/commit/f0374559d32f583ee7c293e19cc162afd4960131))
* docker server build use node22-slim for better-sqlite3 prebuilt ([ed61895](https://github.com/reymooy27/infinite/commit/ed6189569806bc40d6dfc927b6d93028617b7440))
* drop redundant Prisma client copy in postinstall ([03a49ae](https://github.com/reymooy27/infinite/commit/03a49ae8b4346af2ccab886fd86fed58669aa010))
* enable touch terminal scroll ([29889df](https://github.com/reymooy27/infinite/commit/29889df93bd5d83be3bee43dd00dc451d9839b53))
* ensure canvasTransform.current is set on mount before wrapper ready ([670b4e8](https://github.com/reymooy27/infinite/commit/670b4e821921b903a57959029b7d7896e132caf2))
* express 5 wildcard route syntax in dev-browser ([6406ff2](https://github.com/reymooy27/infinite/commit/6406ff2b2a4ee1fe633cc2ae1f7cd68e4a33d48d))
* **file-explorer:** filter nested files recursively across cached subfolders ([a2953c0](https://github.com/reymooy27/infinite/commit/a2953c00c2171b0bbbad145913de824e1ec0b393))
* fixed minimum height for diff section (450px) ([289ae1c](https://github.com/reymooy27/infinite/commit/289ae1cf911079729ec3e6ecd57150a49950a08f))
* fly.toml health check format, gitignore server/prisma ([dd149e5](https://github.com/reymooy27/infinite/commit/dd149e5624e84fc4cf4b1ccd1d9919c819c68338))
* focus mode coding agent opens immediately ([d841e66](https://github.com/reymooy27/infinite/commit/d841e668f8db1a97965b680e031641403d580bc5))
* focus project viewport ([c3e1c41](https://github.com/reymooy27/infinite/commit/c3e1c41b3ab9a0730bfb91d3fd21259de137eecb))
* **focus:** move next terminal button ([39716fc](https://github.com/reymooy27/infinite/commit/39716fc3535f7ee9f77f94135723bfd755b9a1bb))
* **focus:** move window list to dropdown ([e0a0b4b](https://github.com/reymooy27/infinite/commit/e0a0b4b7487839b8f10b7900de519203ebd1ab80))
* **focus:** show all ssh windows ([7fa5c2a](https://github.com/reymooy27/infinite/commit/7fa5c2a121dc60ccb3d47733f7f67f087a3cdf47))
* force canvas re-creation on mount and WS connect ([9a80983](https://github.com/reymooy27/infinite/commit/9a80983f6f0e08f1352b7c2b157d9c32629a3abc))
* force IPv4 for Supabase database connections ([244ee16](https://github.com/reymooy27/infinite/commit/244ee162242750ce850b6ccf52be60e96f57b42b))
* force public relay tunnel urls ([205d575](https://github.com/reymooy27/infinite/commit/205d575f7819b32a66a5947a0a6bd70b59dd8ec5))
* harden terminal scroll sync ([70a8bb4](https://github.com/reymooy27/infinite/commit/70a8bb4f9acbb036927a3c2637e3f1cfdc050356))
* honor shortcut toggle ([7a7cd37](https://github.com/reymooy27/infinite/commit/7a7cd37afff0b3607f1fabe98a41f355e1517b95))
* host networking so docker can reach 9router and backend ([af885c1](https://github.com/reymooy27/infinite/commit/af885c128a0cfd7bcf4857fcef62831fa8c51227))
* hydration mismatch from localStorage in useState initializer ([556dea5](https://github.com/reymooy27/infinite/commit/556dea5f5db2a16a98e19f71ed2745b184b415cd))
* improve mobile tmux clipboard ([b9817c8](https://github.com/reymooy27/infinite/commit/b9817c87e4b05ba7e9f5938d2927766b9b300256))
* improve translator console log proxy and remove emoji filter ([16d7ee8](https://github.com/reymooy27/infinite/commit/16d7ee8c5fa46ab58efd05630a618986a10d676c))
* install chromium in server ([8049397](https://github.com/reymooy27/infinite/commit/80493974a13ad99d5040386335919bfd96175c00))
* keep iframe route in dev browser ([07871d7](https://github.com/reymooy27/infinite/commit/07871d74c7c89d96bd05b194f0f9a7adfbe125c0))
* keep ssh sessions alive ([fb0f6e7](https://github.com/reymooy27/infinite/commit/fb0f6e7dfc21e0af48987f0b363ffd5330e63416))
* let ResizeObserver drive terminal fit instead of calling prematurely ([3d3c20d](https://github.com/reymooy27/infinite/commit/3d3c20daf9103331d195989509ea56e17d01b8fa))
* merge middleware into proxy.ts (Next.js 16 compat) ([99dea5e](https://github.com/reymooy27/infinite/commit/99dea5e64173f8b69d2c7a87336c88484082f15b))
* merge usage panels ([aa16ce9](https://github.com/reymooy27/infinite/commit/aa16ce93054a5cd78617ad70ec3dd8464da8c46c))
* mobile z-index layering & long-press text selection in code editor ([374c7fa](https://github.com/reymooy27/infinite/commit/374c7fa394162f963cd5ed4374e5c4a5c9993697))
* move autoCommand to ws.onopen with 2s delay ([e047605](https://github.com/reymooy27/infinite/commit/e04760535c87162938e99dd814449fef52c845b4))
* **nav:** stabilize window selector ([66dbc73](https://github.com/reymooy27/infinite/commit/66dbc738a7f82b9de61062bf166a8adbeba16fc5))
* new windows placed at viewport center, auto-focus on creation, canvas not locked on focus ([f97839b](https://github.com/reymooy27/infinite/commit/f97839b6eaef97a539a3eb391e02c3916022cb71))
* normalize canvas transform coords ([d52f6f5](https://github.com/reymooy27/infinite/commit/d52f6f5703ac616dbae5efcb6827c55dedf07f96))
* only send autoCommand to first tab in focus mode ([5758b9c](https://github.com/reymooy27/infinite/commit/5758b9cce82cdaca8a095fd502421571985d8a8c))
* pass SSH context to canvas Git ([7a8e98b](https://github.com/reymooy27/infinite/commit/7a8e98bb226645b359a21c53a9b8beafcec3c2e0))
* persist dev browser route ([4290909](https://github.com/reymooy27/infinite/commit/429090990806c10abcf31140c0239a8e4963de9d))
* persist terminal reconnects ([044a98b](https://github.com/reymooy27/infinite/commit/044a98bd854f6bf0d1ff90e9a7ba306d939e3adb))
* preserve autoCommand metadata when placing SSH window ([d51a2cd](https://github.com/reymooy27/infinite/commit/d51a2cde9ab9cb208c3cbed23bf52899de1b3133))
* preserve focus window on exit ([54af970](https://github.com/reymooy27/infinite/commit/54af970904480e4dcd3f29470bd4b1f73ff14605))
* preserve zoom level when exiting focus mode ([68a6ced](https://github.com/reymooy27/infinite/commit/68a6ced903332787194d6af445bcffdcd3c6151f))
* prevent applyInitialTransform from overriding focus exit position ([48af612](https://github.com/reymooy27/infinite/commit/48af6123ed2db43150ac7f6a76126e4b94293c1c))
* prevent autoCommand from being sent multiple times ([ee3d0b4](https://github.com/reymooy27/infinite/commit/ee3d0b4391e63edfac8949f0dc899dea92e573fa))
* prevent double-send of Ctrl+W to terminal ([f0079ce](https://github.com/reymooy27/infinite/commit/f0079cee514fce4e5e72f3ff19a6a7225a752854))
* prevent middle-click paste on terminal and inputs ([f323ee1](https://github.com/reymooy27/infinite/commit/f323ee116982fd92cbda9407141b13f35f4a0f93))
* **projects:** use remote folder browser ([cf738b5](https://github.com/reymooy27/infinite/commit/cf738b562e84d9f604d61f42ad94fdaa66ffb9e5))
* proxy Docker API through Next to avoid CORS ([8353d41](https://github.com/reymooy27/infinite/commit/8353d41faf6ab04f9c3b98d2c61f03dc0c8b40b9))
* proxy target 7891 is server port, not agent ([ed49739](https://github.com/reymooy27/infinite/commit/ed49739b0277bc3229c752924a5ef7faedf8d0d0))
* proxy terminal localhost links ([01bde53](https://github.com/reymooy27/infinite/commit/01bde53d7004b6718210817dd64dc31a572a255f))
* proxy tunnel requests ([6bd2ce7](https://github.com/reymooy27/infinite/commit/6bd2ce73753345a99c4c1747ae9a9d7f19d3a84d))
* random string input from raw ws data in catch block ([81d7ba9](https://github.com/reymooy27/infinite/commit/81d7ba910db43cf3e2cc156422a00a817006720f))
* read git status over ssh ([5d05d86](https://github.com/reymooy27/infinite/commit/5d05d865985fc2cba0af392d3964d1df51b3e661))
* reduce lint baseline ([fbc788b](https://github.com/reymooy27/infinite/commit/fbc788be3e8649ab6e7058fdf0fdb4e278a4c5e9))
* refresh blank terminals ([d804e8f](https://github.com/reymooy27/infinite/commit/d804e8f4707ea60f835c95b39d384ca95ac36a9a))
* remove close button from focus mode top bar ([940f521](https://github.com/reymooy27/infinite/commit/940f521fa40bd8bde2c39fb3d73d5a54068d811c))
* remove coding agent implementation ([183127d](https://github.com/reymooy27/infinite/commit/183127d97d195d13bc2d4cf347e258f9a0f4be55))
* remove duplicate declarations in server/index.ts ([c4c0c45](https://github.com/reymooy27/infinite/commit/c4c0c451458780071ca1551bfe6c862c946ac2ab))
* remove mobile warning banner ([e9f7ba9](https://github.com/reymooy27/infinite/commit/e9f7ba9d1225467048579dae416de68f57284c66))
* remove stale Next.js references after Vite migration ([074b88f](https://github.com/reymooy27/infinite/commit/074b88ffadf521154181d631365aae280fbfda29))
* remove tmux settings row ([717bff7](https://github.com/reymooy27/infinite/commit/717bff7d205613b2ed47e427ac3bb5b49791edd0))
* remove touch select overlay ([2178652](https://github.com/reymooy27/infinite/commit/2178652ba4b78daed303fb67a909af9f5f52ef14))
* remove unsupported mode insensitive on sqlite ai-provider ([c5f3554](https://github.com/reymooy27/infinite/commit/c5f355467cd8b9f4c90d2a8f865a6277ba3e822b))
* remove User FK constraints from schema, fix connection creation ([bfdd6ff](https://github.com/reymooy27/infinite/commit/bfdd6ff0a14d68fa6c2aadf23ef1f0254b9d9047))
* reset git panel state on switch ([7d1318f](https://github.com/reymooy27/infinite/commit/7d1318fd24b9a6df918ba3664b3816c8ae7f2db7))
* responsive commit details view for mobile ([01fabf8](https://github.com/reymooy27/infinite/commit/01fabf82bd451092826ce2997a79690ae5b32a15))
* restore canvas focus target ([a8ca1d5](https://github.com/reymooy27/infinite/commit/a8ca1d5c35690059d19a207be8cd8dfd4fa7e014))
* restore focus+center for window manager and navigation ([e0b9511](https://github.com/reymooy27/infinite/commit/e0b951110362822042ee2a980b3a89b44f09aead))
* restore project switcher behavior ([3011738](https://github.com/reymooy27/infinite/commit/30117385bdaa8b163951dabd29a23768ef8826e0))
* restore terminal focus ([047c9b1](https://github.com/reymooy27/infinite/commit/047c9b16be634de03d230e19e4ab6141342b1318))
* retry terminal fit.fit() until container has non-zero dimensions ([3bbf792](https://github.com/reymooy27/infinite/commit/3bbf7921ba839694a36f8261887901de2e2ad4b0))
* return relative tunnel urls ([395eb4b](https://github.com/reymooy27/infinite/commit/395eb4b8508cac72056e14ea1aa4098ff847c892))
* rewrite terminal localhost host ([7f6b082](https://github.com/reymooy27/infinite/commit/7f6b082c7108acf691062b09a81b337671cd2a9f))
* robust docker output parsing, drop pty ([ae6ff98](https://github.com/reymooy27/infinite/commit/ae6ff982acaa0647e0442535dfeec06c7aa9c6d2))
* serialize terminal attaches ([bbf9075](https://github.com/reymooy27/infinite/commit/bbf907509280c2dbb034a90ca2e06027aae3540d))
* set ssh project cwd ([043cde4](https://github.com/reymooy27/infinite/commit/043cde44fbe39d56921c93403dcc592bddfb863b))
* settings panel now scrollable ([340458c](https://github.com/reymooy27/infinite/commit/340458cf6c9536d8fd7bd5917160c2a0999d87c2))
* shortcut drawer floats at bottom of viewport outside terminal ([3e8878a](https://github.com/reymooy27/infinite/commit/3e8878a75438188ec6471433b5ed99dd8b0b2787))
* shortcut drawer floats below terminal window using portal ([c08c6bc](https://github.com/reymooy27/infinite/commit/c08c6bc5d1c1a5194cc044a11cd0db040cbc4648))
* shortcut drawer follows window when dragged ([2709bfe](https://github.com/reymooy27/infinite/commit/2709bfe1739578ad7c77bc42fcbe6d26a0a3390f))
* shortcut drawer no longer covers QuickBar and resize handles ([9875a9a](https://github.com/reymooy27/infinite/commit/9875a9a94b39570ff05afcd3f5744137adb6587b))
* shortcut drawer opens downward below QuickBar ([32c996a](https://github.com/reymooy27/infinite/commit/32c996ac6034212538b413e9b0281d1ccf2c2f58))
* shortcut drawer z-index above system overlays ([5566402](https://github.com/reymooy27/infinite/commit/55664020bc4d892ab4592294183ad47f67819707))
* shortcut UI no longer covers resize handle or desktop shortcuts ([f6beaa9](https://github.com/reymooy27/infinite/commit/f6beaa9b924061ac82b9c15eaa3f71ce8a48ee31))
* show correct commit file diff when clicking file in commit details ([a18ebe1](https://github.com/reymooy27/infinite/commit/a18ebe13e4c471d12da99ad9e3eb4d7af35a4e17))
* show usage model names ([1c59829](https://github.com/reymooy27/infinite/commit/1c598299795826c730f112cc3cea7af5393802e8))
* **sidebar:** align and dismiss desktop menu ([7790223](https://github.com/reymooy27/infinite/commit/7790223d7036e54e5680b5d069ed2da8c302adc2))
* **sidebar:** increase desktop modal offset ([b6a36da](https://github.com/reymooy27/infinite/commit/b6a36dabdd5041bed9ddc3aeaa64e00e045d2566))
* **sidebar:** move desktop modal lower ([3169bd1](https://github.com/reymooy27/infinite/commit/3169bd1e0f9bd7de53aa629c11c319393990890a))
* skip beforeunload alert in dev mode ([4fc9c60](https://github.com/reymooy27/infinite/commit/4fc9c607f52c32980b7088fb011d7cd1d62153d0))
* soften terminal selection fill ([ae031ab](https://github.com/reymooy27/infinite/commit/ae031abcf8cefc14afc0efcab7d3ea70fe1f762e))
* SSH terminal keepalive and reconnect buffer preservation ([4ef4b9c](https://github.com/reymooy27/infinite/commit/4ef4b9c6597033489b9095023a3db0304ade411d))
* SSH WS keepalive ping every 20s, reconnect on tab focus if stale ([1c9a26f](https://github.com/reymooy27/infinite/commit/1c9a26fc2353a1f7bd0b31e737a03d19367c0d49))
* **ssh:** avoid smooth scroll on resize ([250047e](https://github.com/reymooy27/infinite/commit/250047eed7af06a93e02d876678756ac57b07bb0))
* **ssh:** clear startup cwd output ([2585734](https://github.com/reymooy27/infinite/commit/2585734cca465db6c08f70c694d7a99eefd1b47a))
* **ssh:** enable tmux set-titles so terminal titles reach the browser ([4e5705a](https://github.com/reymooy27/infinite/commit/4e5705a82120fb4e1b37c57048b16a2150c22ee1))
* **ssh:** guard clipboard.writeText for non-secure contexts ([e4f9495](https://github.com/reymooy27/infinite/commit/e4f9495bd76a8a00615d63eaf63e0592051583c1))
* **ssh:** hide startup cwd command ([357e081](https://github.com/reymooy27/infinite/commit/357e081e0f0425398c12fd02a67c60e3a5840ec9))
* **ssh:** keep terminal above keyboard ([3e89a2f](https://github.com/reymooy27/infinite/commit/3e89a2f1e9e0bfe12660bfec4f6c1ffee98c1560))
* **ssh:** keep viewport on resize ([88651b5](https://github.com/reymooy27/infinite/commit/88651b5606eba65d0c38133b855fbbaeac8cbc00))
* **ssh:** preserve terminal viewport state ([acacc42](https://github.com/reymooy27/infinite/commit/acacc429bbf8c92b3e0ab04f90bddbe5d580e0ee))
* **ssh:** prevent autoCommand re-send on reconnect ([aec4872](https://github.com/reymooy27/infinite/commit/aec48725d7d1b82753329c29bdb803ebad15c82b))
* **ssh:** reconnect stale terminal sessions ([f268f4b](https://github.com/reymooy27/infinite/commit/f268f4b05b1a694f81c9612d172969bdbc4e1939))
* **ssh:** reduce resize scroll jitter ([d9f87d1](https://github.com/reymooy27/infinite/commit/d9f87d1a047b15fc474c2e4efbd777826ffb4803))
* **ssh:** restore replay and local buffer for session persistence ([4a6e3aa](https://github.com/reymooy27/infinite/commit/4a6e3aae7d91925bbb069d81d449b984460b28f4))
* stabilize browser backend ([d72cac9](https://github.com/reymooy27/infinite/commit/d72cac927e74e177e78eab6d80a0609b31148021))
* stabilize canvas positioning ([e83df25](https://github.com/reymooy27/infinite/commit/e83df2569c5a98fa6d20d25fcd2aed682deca7c1))
* stabilize ssh pane ([d72b65f](https://github.com/reymooy27/infinite/commit/d72b65f7a5742622be31b3da796a1ac40bc74400))
* stabilize terminal scroll ([3216544](https://github.com/reymooy27/infinite/commit/32165448fee57bf0487f330db8ecb3c8d1ad5aa2))
* stacked commit details layout + fix file diff loading ([2d5de75](https://github.com/reymooy27/infinite/commit/2d5de75d80e80ea91e43032c882eadea978de6ff))
* **state:** stop focus mode update loop ([7311807](https://github.com/reymooy27/infinite/commit/7311807db7055644fadef258f24588b194773e96))
* stop auto-centering viewport on every focus change ([6b1f6b7](https://github.com/reymooy27/infinite/commit/6b1f6b757fdfc5636b772779db4ffe01923dc26e))
* stop terminal replay jitter ([9987fb0](https://github.com/reymooy27/infinite/commit/9987fb06003273406d7698e37da93c9dc26c58ae))
* strip protocol from SSH host input before validation ([7424515](https://github.com/reymooy27/infinite/commit/74245151f526dfedb6fbc560e0deb94496c1053f))
* switch to JWT session strategy, add tmux window list shortcut ([2948939](https://github.com/reymooy27/infinite/commit/294893991139c923f326f93c3c255bbf92f13baa))
* **switcher:** link usage widget ([0c42511](https://github.com/reymooy27/infinite/commit/0c42511a71ae99aef2f5824f6d7da1a757a881c1))
* **switcher:** rebalance mobile dropdown ([4efa7e1](https://github.com/reymooy27/infinite/commit/4efa7e19cd2d3cc09edc073d92a35fabafa3e0f9))
* **switcher:** restore usage recap ([89777fb](https://github.com/reymooy27/infinite/commit/89777fb547a686751c1de66c38291716c029bd2e))
* **switcher:** trim mobile usage footer ([c8e50f5](https://github.com/reymooy27/infinite/commit/c8e50f5868e819efa0176199c318f64bb904b479))
* sync git panel with terminal cwd ([8cc5969](https://github.com/reymooy27/infinite/commit/8cc5969a83cda6f9e34572b8ea676731394fb17c))
* sync server usage periods with client ([859f97e](https://github.com/reymooy27/infinite/commit/859f97e8916013ed15d8e4c72c03f2289255efef))
* terminal scroll buttons send Page Up/Down keys ([8e3e595](https://github.com/reymooy27/infinite/commit/8e3e5954b7c50e98f5e891dbdd4a01c062d80dcf))
* **terminal:** gate mobile bottom inset ([a35f157](https://github.com/reymooy27/infinite/commit/a35f157469360bf742050ff0e9c5e4034b01de77))
* **terminal:** keep keyboard inset in focus mode ([46e307e](https://github.com/reymooy27/infinite/commit/46e307e81ad85a4aa2ed8a559759ae9aae2db9dc))
* **terminal:** remove inverted ! in custom key handler ([d4221d4](https://github.com/reymooy27/infinite/commit/d4221d4a4057001ed607d44b9fd42cb1ebb6f776))
* **terminal:** stabilize focus scroll ([31b2e78](https://github.com/reymooy27/infinite/commit/31b2e785affa57d653f96b969469b63e0fd3bd9a))
* track autoCommand per tab to prevent duplicate sends ([50bc6e5](https://github.com/reymooy27/infinite/commit/50bc6e58ec59c20a271e6ed5dd03b088d51f4411))
* trap ctrl+w and esc in terminal ([fc2e849](https://github.com/reymooy27/infinite/commit/fc2e8493247d465203596781290a57af393d3f14))
* try both secure and non-secure salt for JWT verification ([65e9ee2](https://github.com/reymooy27/infinite/commit/65e9ee2012874b56ef2b4204020abd6d00b6e896))
* **ui:** remove bad font and UUID crash ([ccb2cc7](https://github.com/reymooy27/infinite/commit/ccb2cc75ef53172097132377070658cad66a844e))
* **ui:** restore modal settings flow ([ff1d3e9](https://github.com/reymooy27/infinite/commit/ff1d3e9dc889669c17bcb86bbc55b95f2f20e03f))
* upload progress stuck due to stale ref rendering ([595019d](https://github.com/reymooy27/infinite/commit/595019dab3adfd91e8a1037e97b8ffcb1c1ff96d))
* **usage:** keep model names visible ([a684a69](https://github.com/reymooy27/infinite/commit/a684a69dc1d0158048285670992a47e0da3d7c83))
* **usage:** widen summary card ([619be68](https://github.com/reymooy27/infinite/commit/619be6870d2db687fb88dde8fe7f30ebacd002e5))
* use 24h time format and correct provider in recent usage ([6695e9b](https://github.com/reymooy27/infinite/commit/6695e9bff0545637af1d008b849fe3831cb91d0f))
* use hostname instead of host to avoid port collision ([f9e1b2b](https://github.com/reymooy27/infinite/commit/f9e1b2bc633813ae337c07ae1928637af272099e))
* use relative API path for Vite proxy instead of hardcoded URL ([bc93bae](https://github.com/reymooy27/infinite/commit/bc93bae78c03c47b3bbb7100b97aecaa15cb7339))
* use tab-separated docker format not table ([9a12b30](https://github.com/reymooy27/infinite/commit/9a12b30eab27ed28c2f3604e3a64002171d5a00a))
* use Tailscale funnel URL for WS server ([3315bf7](https://github.com/reymooy27/infinite/commit/3315bf7d9547434c00e1954934ab52daf461366e))
* vite proxy target port 7891 -&gt; 3000 ([c995f47](https://github.com/reymooy27/infinite/commit/c995f47399e0d5eceb1c9b4bde455b5839453c40))
* **window:** pass scale to Rnd to correct drag offset under zoom; store default dimensions in openApp ([29a240f](https://github.com/reymooy27/infinite/commit/29a240f335260e690686d922d62a2360675ecd6e))
* **window:** shrink resize handles ([6444aeb](https://github.com/reymooy27/infinite/commit/6444aebab9a8a29658b2c8d1459653b56b2ee51f))
* WS auth - support authjs.session-token cookie and query param fallback ([fd98626](https://github.com/reymooy27/infinite/commit/fd98626b7ea4339750089fd29282a5a39fdc6daa))
* **ws:** use same-origin host instead of hardcoded :7891 ([e7b958f](https://github.com/reymooy27/infinite/commit/e7b958f5f1ea9b6d8798538ebc274c3cb06c12bc))
* xterm link click offset and mobile terminal selection ([800c98c](https://github.com/reymooy27/infinite/commit/800c98c3ffe6af9be5b3563ae4c1a08ba9d40794))


### Performance Improvements

* batch browser frames ([b850f84](https://github.com/reymooy27/infinite/commit/b850f8447e73cc7b1c624ead272d4fbf25929069))
* binary WebSocket frames for SSH terminal data path ([532f966](https://github.com/reymooy27/infinite/commit/532f966846da824c31797bcb0b301d9a8e835e79))
* shrink frontend image 1.7GB-&gt;377MB via Next.js standalone output ([c0c33c1](https://github.com/reymooy27/infinite/commit/c0c33c1c4764f2f48af8fbb4287e71eac46d02e1))
* smooth canvas zoom, fix browser page zoom interception ([9906c42](https://github.com/reymooy27/infinite/commit/9906c426dfd3e9c47316bde08d113be2fe9b9ceb))
* speed up browser canvas ([be3f792](https://github.com/reymooy27/infinite/commit/be3f792db15790aea542bd5cd1302aa5bc24248b))


### Reverts

* restore touch selection ([393acbf](https://github.com/reymooy27/infinite/commit/393acbf8259c32781f337d910aafecec5c06e927))
