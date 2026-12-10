# OS-203a 路 闄嶇骇鏄惧舰杩斿伐锛氬彸鏍忓叆鍙ｄ笉璁告秷澶便€佽缃尯鎻愮ず蹇呴』鍛戒腑

| 椤?| 鍊?|
|---|---|
| 鎵规 | 绗洓鎵癸紙娈靛唴杩斿伐锛夛紱涓诲崟 [OS-203](OS-203-degraded-surfaces.md) |
| 渚濊禆 | OS-203锛坄1077313`锛?|
| 鍏佽鏀瑰姩 | `public/**`銆乣test/**`銆乣tools/**`銆乣docs/**`銆乣ARCHITECTURE.md`銆乣AGENTS.md`銆乣README.md` |
| 椋庨櫓 | 涓€斺€斾袱澶勬覆鏌撴潯浠讹紱涓嶆柊澧炵鐐广€佷笉鍔ㄥ悗绔?|
| 鐘舵€?| 宸查獙鏀讹紙2026-12-09 浣滆€呰瀹氳拷璁わ紱璇佹嵁锛氶獙鏀惰褰?OS-203-acceptance.md锛堝惈鏈崟杩斿伐锛夛級 |

閫氱敤瑙勫垯瑙?[`../COMMON-RULES.md`](../COMMON-RULES.md)銆?

## 涓轰粈涔堣繑宸ワ紙鐩戠潱绾?2026-11-26 娴忚鍣ㄥ疄娴嬶紜婧愮爜鏍稿锛?

宸插ソ鐨勯儴鍒嗭紙涓嶈繑宸ワ級锛氶檷绾ч〉绛剧伆鏄撅紜`aria-disabled`锛嬫偓鍋滆鏄庯紱鐐归檷绾ч〉绛捐鎷︿綇锛涙繁閾惧己鍒惰繘鍏ョ粰璇存槑椤碉紙銆屾壆婕?路 鏆備笉鍙敤锛忕己灏戞墍闇€鑳藉姏锛歵ext.analyze@1锛堜緵缁欐柟锛氭枃鏈唴鏍革級锛忓幓鎻掍欢娌荤悊鍙?鈫掋€嶏級锛沗slotState`銆乣missingText`銆乣degradedViewHtml` 閮藉湪涓旀纭紱`app.js` 閲屽凡鏃?`slotHas(`銆?

涓ゅ娌″仛鍒帮細

### 1. 鍙虫爮鍏ュ彛鍦ㄩ檷绾ф椂琚殣钘忥紝鑰屼笉鏄伆鏄?

娴忚鍣ㄥ疄娴嬶細鎶?`analysis` 鍋滅敤銆乣text` 鍋滅敤銆乣analysis` 閲嶅紑锛堥€犲嚭闄嶇骇锛夊悗锛屾鏂囬〉鐨勩€屽垎鏋愭湰绔犮€嶆寜閽?`hidden="true"`銆?*瀹屽叏娑堝け**銆?

- 婧愮爜锛歚public/app.js:1968` 鐨勬寜閽敤 `slotAction('right', 'analysis', '鍒嗘瀽鏈珷')` 鐢熸垚灞炴€э紱杩欎釜 helper 鍦ㄣ€屼笉鍦ㄦ姇褰遍噷銆嶆椂鐩存帴缁?`hidden`锛岃€岄檷绾т欢**鍦?*鎶曞奖閲屼絾闇€瑕佺殑鏄€岀伆鏄撅紜涓嶅彲鐐癸紜甯?title銆嶃€?
- 宸ュ崟鍘熸枃瑕佹眰锛氥€屽仠鐢ㄧ収鏃ч殣钘忥紱闄嶇骇鍒欑疆鐏颁繚鐣欏苟甯﹀悓鏍风殑 `title`銆嶃€傜幇鍦ㄦ妸銆岄檷绾с€嶄篃褰撴垚浜嗐€岄殣钘忋€嶃€?

### 2. 璁剧疆鍖洪檷绾ф彁绀烘病鐢熸晥锛屼粛鍑哄畬鏁村彲缂栬緫琛ㄥ崟

娴忚鍣ㄥ疄娴嬶細`imagegen` 闄嶇骇鏃讹紝銆屽紩鎿庝笌瀛樺偍銆嶉噷鐢熷浘銆佽瘑鍥句袱鍧椾粛鏄畬鏁磋〃鍗曪紙Endpoint锛忔ā鍨嬶紡Key锛忎繚瀛橈紡娴嬭瘯杩炴帴鍏ㄥ湪锛夛紝娌℃湁鍑洪檷绾ц鏄庛€?

- 婧愮爜锛歚public/views/settingsViews.mjs` 纭疄鏈?`degradedNoticeHtml(id)` / `degradedCardHtml(id, healthy)`锛屼篃濂楀湪浜嗙敓鍥撅紙绗?240銆?90 琛岋級涓庣煡璇嗗簱锛堢 590 琛岋級涓婏紝浣嗗疄娴嬫病鍛戒腑鈥斺€旇鏄庡畠鍒ゅ畾鐨勬暟鎹簮涓庡疄闄?`state.plugins` 鐨勫瓧娈靛涓嶄笂锛坄status`锛廯modules` 鍙栨硶鏈夐棶棰橈級锛屾垨 `moduleOn()` 閭ｄ竴灞傚厛鎶婂畠鎸℃帀浜嗐€?
- 缁撴灉锛氱敤鎴风湅鍒颁竴浠借兘鏀逛絾鏀逛簡涓嶇敓鏁堢殑琛ㄥ崟鈥斺€旀鏄?OS-146 閾佸緥锛堛€岀晫闈笂鍑虹幇鐨勬瘡涓缃」蹇呴』鏈夌湡瀹炴秷璐硅€呫€嶏級绂佹鐨勯偅绉嶆閰嶇疆銆?

## 浠诲姟

### 1. 鍙虫爮鍏ュ彛锛氬仠鐢ㄩ殣钘忋€侀檷绾х伆鏄?

`public/app.js`锛?

- `slotAction(slot, page, label)`锛堟垨绛変环 helper锛夋敼鎴愪笁鎬侊細
  - 涓嶅湪鎶曞奖閲岋紙鍋滅敤锛夆啋 `hidden`锛堜繚鎸佺幇鐘讹級锛?
  - 鍦ㄦ姇褰遍噷涓?`degraded` 鈫?**鍙銆乣disabled`銆乣aria-disabled="true"`銆乣title` 鐢?`missingText(...)`**锛堢粡娉ㄥ叆锛屼笉璁稿湪 app.js 閲屾柊鍐欎竴浠芥枃妗堬級锛?
  - 鍦ㄦ姇褰遍噷涓斿仴搴?鈫?鐜扮姸涓嶅彉銆?
- 鍚屾牱鐨勪笁鎬佸鐞嗗彟澶栦笁澶勶細`analysisOn`銆佹帹婕斻€岀敓鍥俱€嶆寜閽€侀《鏍忋€屽鍏?瀵煎嚭銆嶆寜閽€?*闄嶇骇涓€寰嬪彲瑙佷絾缃伆**锛屼笉璁稿啀鍑虹幇銆岄檷绾у嵆娑堝け銆嶃€?

### 2. 璁剧疆鍖猴細鎻愮ず蹇呴』鐪熺殑鍛戒腑

`public/views/settingsViews.mjs`锛?

- 淇?`degradedNoticeHtml(id)` 鐨勬暟鎹簮锛氫粠娉ㄥ叆鐨勩€屾ā鍧楃姸鎬併€嶅彇锛坄state.plugins.modules` 閲岃 id 鐨?`status`锛廯missing`锛廯requires`锛夛紝鑰屼笉鏄粠 ui-state 鎴栧埆鐨勫奖瀛愬瓧娈垫帹鏂€?
- 鐢熷浘銆佽瘑鍥俱€佺煡璇嗗簱涓夊潡鍦ㄩ檷绾ф椂蹇呴』锛?*涓嶅嚭鍙紪杈戣〃鍗曪紡涓嶅嚭淇濆瓨涓庢祴璇曟寜閽?*锛屽彧鍑轰竴鏉¤鏄庯紙妯″潡鍚嶃€佺己浠€涔堛€佽皝璇ヤ緵缁欍€佸幓鎻掍欢娌荤悊鍙版垨寮曟搸璁剧疆鐨勬寚寮曪級銆?
- 鍒ゅ畾鍑芥暟淇濇寔绾€佸彲娴嬶細鎶娿€岀粰瀹?payload锛媔d 鈫?鏄惁闄嶇骇銆佸嚭浠€涔堣鏄庛€嶆娊鎴愬叿鍚嶅鍑猴紙濡?`settingsCardState(payload, id)`锛夛紝渚?Node 娴嬭瘯鐩存帴璋冦€?

### 3. 娴嬭瘯锛堝繀椤昏兘鍦ㄣ€屾病淇ソ銆嶆椂绾級

`test/degradedSurfaces.test.mjs` 鍔犱緥锛?

- **鍙虫爮涓夋€?*锛氭瀯閫犮€屼笉鍦ㄦ姇褰便€嶃€屽湪鎶曞奖浣?degraded銆嶃€屽仴搴枫€嶄笁绉?slots锛媘odules 澶瑰叿锛屾柇瑷€ helper 杈撳嚭鍒嗗埆鏄?`hidden`锛廯disabled`锛媊aria-disabled`锛媊title` 鍚兘鍔?id锛忔棤闅愯棌鏃犵鐢ㄣ€?
- **璁剧疆鍖哄懡涓?*锛氱粰涓€浠?`imagegen` 闄嶇骇鐨?payload锛屾柇瑷€鐢熷浘锛忚瘑鍥句袱鍧?*涓嶅惈** `id="mcfg-image-endpoint"`銆乣data-action="config-save"`銆乣data-probe-kind="image"`锛屼笖鍚檷绾ц鏄庝笌鑳藉姏 id锛涚煡璇嗗簱鍚岀悊锛涘仴搴?payload 涓嬩笁鍧楄〃鍗曠収甯搞€?
- **绾嚱鏁?*锛歚settingsCardState()` 瀵瑰仴搴凤紡闄嶇骇锛忓仠鐢ㄤ笁鎬佸悇涓€鏉°€?

## 涓嶅仛

- 涓嶆敼闄嶇骇椤电銆佽鏄庨〉銆乣slotState`銆乣missingText`锛堣繖浜涘凡楠屾敹锛夈€?
- 涓嶅姩鍚庣銆佷笉鏀?`moduleOn` 鐨勫惎鍋滆涔夛紙鍚仠浠嶅彧鐪?ui-state锛夈€?

## 楠屾敹

- 鏈哄櫒闂ㄧ鍏ㄧ豢锛沗app.js` 琛屾暟涓嶅锛堝綋鍓?10,095锛夛紱`git diff --check` 骞插噣銆?
- **娴忚鍣ㄥ疄娴嬪繀鍋?*锛堣繖鏄己闄风殑鍙戠幇鏂瑰紡锛夛細閫犲嚭闄嶇骇鍚庘€斺€?a) 姝ｆ枃椤点€屽垎鏋愭湰绔犮€嶆寜閽彲瑙佷絾鐏版樉涓旀偓鍋滄湁璇存槑锛?b) 銆屽紩鎿庝笌瀛樺偍銆嶉噷鐢熷浘锛忚瘑鍥句笉鍐嶆槸鍙紪杈戣〃鍗曘€佸嚭闄嶇骇璇存槑銆備袱鏉″悇璐翠竴寮犳埅鍥句笌 DOM 鏂█锛坄disabled`锛忔棤 `config-save`锛夈€?
- 鍙嶈瘉锛氭妸 `slotAction` 鐨勯檷绾у垎鏀敼鍥?`hidden`锛屽彸鏍忎笁鎬佹祴璇曞繀椤荤孩锛涙妸 `degradedNoticeHtml` 鏀瑰洖绌轰覆锛岃缃尯鐢ㄤ緥蹇呴』绾€傝创杈撳嚭鍚庤繕鍘熴€?
## 鏂藉伐鍥炴姤锛堢紪鎺掑櫒鑷姩褰掓。锛?

> 妯″瀷 hy4flash 路 绗?1 杞?路 娴嬭瘯 缁匡紙tests 893 路 pass 891 路 fail 0 路 skip 2锛?路 闂ㄧ 缁?路 e2e 姘存祾锛嬫柊寤猴紙闅旂 daemon锛夌豢 路 8807 鏈姩

```text
CHANGED:
- `public/views/registry.mjs` 鈥?鏂板瀵煎嚭绾嚱鏁?`slotActionAttrs(state, title, options)`锛氬仠鐢ㄢ啋`hidden`銆侀檷绾р啋鍙锛嬪師鐢?`disabled`锛媊aria-disabled="true"`锛嬫敞鍏ョ殑 `title`銆佸仴搴封啋鍙甫 `title`銆?
- `public/app.js` 鈥?浠呮浛鎹?`slotAction` 涓€琛岋紙10,095 琛屼笉澧烇級锛岃浆浜?`registryModule.slotActionAttrs(...)`锛涘洓澶勮皟鐢ㄧ偣锛堝垎鏋愭湰绔狅紡鍓ф湰鍒嗘瀽锛忔帹婕旂敓鍥撅紡椤舵爮瀵煎叆瀵煎嚭锛変繚鎸侊紝涓夋€佺粺涓€鐢熸晥銆?
- `public/views/settingsViews.mjs` 鈥?鏂板瀵煎嚭绾嚱鏁?`settingsCardState(payload, id, missingText)`锛屽彧璇?`state.plugins.modules`锛堝惈浠庡悓涓€ payload 娲剧敓渚涚粰鏂瑰弸濂藉悕锛夛紝浜у嚭妯″潡鍚嶏紡缂轰粈涔堬紡璋佷緵缁欙紡鍘绘不鐞嗗彴鎸囧紩锛沗degradedNoticeHtml` 鏀硅蛋瀹冿紝鐢熷浘锛忚瘑鍥撅紡鐭ヨ瘑搴撻檷绾ф椂鏁村潡琛ㄥ崟琚鏄庢浛鎹€?
- `test/degradedSurfaces.test.mjs` 鈥?鏂板 4 渚嬶紙鍙虫爮涓夋€侊紡璁剧疆鍖哄懡涓紡`settingsCardState` 涓夋€侊紡婧愮爜闂ㄧ锛屽惈鍙嬪ソ鍚嶆柇瑷€锛夛紱鍘?OS-203 璁剧疆鍖虹敤渚嬩粎鎶婂す鍏?`plugins.modules` 鐢辩┖鏁扮粍琛ユ垚 `[imagegen鍗? knowledge鍗`锛堟暟鎹簮鍙樻洿鍚庣殑绛変环澶瑰叿鏀瑰啓锛屾柇瑷€涓€鏉℃湭鍑忥級銆?
- `README.md`銆乣AGENTS.md`銆乣ARCHITECTURE.md`銆乣docs/number-anchors.json` 鈥?鏀跺熬鎸夊簭鍥炲啓娴嬭瘯鏁?893锛忓墠绔鏁?21,940 绛夋満鍣ㄩ敋銆?

VERIFIED:
- `node --test test/degradedSurfaces.test.mjs` 鈫?13/13 杩囥€?
- `node .zcode/run-gate.mjs` 鈫?893 渚嬶紡891 杩囷紡0 鎸傦紡2 璺宠繃銆?
- `node tools/acceptance/acceptance.mjs` 鈫?29 杩囷紡0 鎸傦紡0 璀︺€?
- `node tools/number-anchors.mjs` 鈫?鍥炲啓 893 渚嬶紱`--check` 鈫?涓€鑷淬€?
- 鏀跺熬椤哄簭锛歚npm run arch:stats` 鈫?`node tools/number-anchors.mjs` 鈫?`node tools/acceptance/acceptance.mjs`锛堝叏缁匡級锛沗git diff --check` 骞插噣锛涙湭鎵ц浠讳綍 git 鍐欐搷浣滐紱涓存椂鎺㈤拡鑴氭湰宸插垹銆?
- 鍙嶈瘉锛堜复鏃舵敼鍥炲潖瀹炵幇鍚庤窇娴嬭瘯锛屽啀杩樺師锛夛細鎶?`slotActionAttrs` 闄嶇骇鍒嗘敮鏀规垚 `hidden` 鈫?鍙虫爮涓夋€佺敤渚嬬孩锛坧ass 12/fail 1锛夛紱鎶?`degradedNoticeHtml` 鏀规垚绌轰覆 鈫?鍘熻缃尯鐢ㄤ緥銆佹柊璁剧疆鍖虹敤渚嬨€佹簮鐮侀棬绂佷笁鏉＄孩锛坧ass 10/fail 3锛夈€傝繕鍘熷悗 13/13 杩囷紝鏃犳畫鐣欏弽璇佷唬鐮併€?
- 娴忚鍣ㄥ疄娴嬶紙`startDaemon({ port: 0 })` 涓存椂杩涚▼锛屾湭纰?8807锛夛細(a) 姝ｆ枃椤?`analyze-toggle` DOM = `{hidden:false, disabled:true, aria:"true", degraded:"1", title:"缂哄皯鎵€闇€鑳藉姏锛歵ext.analyze@1鈥?}`锛屾埅鍥?`d:/tmp/os203a-right.png`锛?b) 璁剧疆路寮曟搸涓庡瓨鍌?DOM = `imageEndpoint:false, imageProbe:false, imageSave:false, visionSave:false, kbUrl:false, kbSave:false`锛屼袱鏉￠檷绾ц鏄庡惈 `media.generate@1/media.describe@1锛堜緵缁欐柟锛氬獟浣撳紩鎿庯級` 涓庛€屽幓鎻掍欢娌荤悊鍙般€嶆寜閽紝鎴浘 `d:/tmp/os203a-settings.png`銆俙agent-browser close` 宸叉墽琛屻€?

LIMITATIONS: 鏃?
```
