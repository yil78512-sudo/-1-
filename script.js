
// ===== 背景音乐 + 发型语音（最小修改版） =====
const bgm = document.getElementById("bgm");

// BGM 只做低声铺底；发型语音播放时临时压低，避免抢声音。
const BGM_NORMAL_VOLUME = 0.22;
const BGM_DUCK_VOLUME = 0.09;

// 六个发型与六段语音一一对应。
const NARRATION_CONFIG = {
  leftChuibinBlue: { src: "audio/高髻垂鬓.mp4", volume: 1.00 },
  leftChuibinChild: { src: "audio/高髻垂鬓.mp4", volume: 1.00 },
  gaoji: { src: "audio/高髻.mp4", volume: 0.88 },
  shuanghuan: { src: "audio/双环髻.mp4", volume: 1.00 },
  firstPanelTwoPeopleShuanghuan: { src: "audio/双环髻.mp4", volume: 1.00 },
  firstPanelPairShuanghuanChuibin: { src: "audio/双鬟垂髻.mp4", volume: 0.88 },
  middleHair: { src: "audio/双鬟高髻.mp4", volume: 0.88 },
  shuangluan: { src: "audio/双鬟髻.mp4", volume: 1.00 }
};

const narrationAudios = {};
let activeNarration = null;
let bgmFadeFrame = null;

function fadeBGM(targetVolume, duration = 420){
  if(!bgm){ return; }
  if(bgmFadeFrame){ cancelAnimationFrame(bgmFadeFrame); }
  const startVolume = bgm.volume || 0;
  const startTime = performance.now();
  function step(now){
    const progress = Math.min(1, (now - startTime) / duration);
    bgm.volume = startVolume + (targetVolume - startVolume) * progress;
    if(progress < 1){ bgmFadeFrame = requestAnimationFrame(step); }
  }
  bgmFadeFrame = requestAnimationFrame(step);
}

function startBGM(){
  if(bgm){
    bgm.volume = BGM_NORMAL_VOLUME;
    bgm.play().catch(()=>{});
  }
}

function getNarrationAudio(key){
  const cfg = NARRATION_CONFIG[key];
  if(!cfg){ return null; }
  if(!narrationAudios[key]){
    const audio = new Audio(cfg.src);
    audio.preload = "auto";
    audio.volume = cfg.volume;
    narrationAudios[key] = audio;
  }
  return narrationAudios[key];
}

function stopNarration(){
  if(activeNarration){
    try{
      activeNarration.pause();
      activeNarration.currentTime = 0;
    }catch(e){}
    activeNarration = null;
  }
}

function playNarrationForKey(key){
  const audio = getNarrationAudio(key);
  const cfg = NARRATION_CONFIG[key];
  if(!audio || !cfg){ return null; }
  stopNarration();
  audio.volume = cfg.volume;
  audio.currentTime = 0;
  activeNarration = audio;
  fadeBGM(BGM_DUCK_VOLUME);
  audio.onended = ()=>{
    if(activeNarration === audio){
      activeNarration = null;
      fadeBGM(BGM_NORMAL_VOLUME);
    }
  };
  audio.play().catch(()=>{
    if(activeNarration === audio){ activeNarration = null; }
    fadeBGM(BGM_NORMAL_VOLUME);
  });
  return audio;
}

const stage = document.getElementById("stage");
const cameraVideo = document.getElementById("camera");
const dynamicVideo = document.getElementById("dynamicVideo");
const focusRect = document.getElementById("focusRect");

const leftCard = document.getElementById("leftCard");
const rightCard = document.getElementById("rightCard");
const centerCard = document.getElementById("centerCard");
const gaojiCard = document.getElementById("gaojiCard");
const middleHairCard = document.getElementById("middleHairCard");
const leftChuibinCard = document.getElementById("leftChuibinCard");
const shuangluanCard = document.getElementById("shuangluanCard");
const shuanghuanChuibinCard = document.getElementById("shuanghuanChuibinCard");

const statusText = document.getElementById("statusText");
const directionText = document.getElementById("directionText");
const dwellText = document.getElementById("dwellText");
const blinkText = document.getElementById("blinkText");
const startBtn = document.getElementById("startBtn");
const calibrateBtn = document.getElementById("calibrateBtn");
const camDot = document.getElementById("camDot");
const camLabel = document.getElementById("camLabel");

let centerX = 0.5;
let displayX = 0.5;
let visualX = 0.5;
let faceMesh = null;
let running = false;

let currentTargetKey = null;
let dwellStart = performance.now();
let activeCard = null;
let activeTimer = null;
let hardCooldownUntil = 0;

// ===== 灵敏触发容错：用于“双鬟垂髻”人物组 =====
// 摄像头眼动追踪会轻微左右抖动，因此该人物组短暂离开热区时不立刻清零。
let lastTolerantSeenAt = 0;


// 视觉聚焦框宽度。这里和 CSS 里的 .focus-rect width:14% 保持一致。
const FOCUS_WIDTH_RATIO = 0.14;
const DWELL_MS = 2000;
const FRONT_SHOW_MS = 5000;

// ===== 人物热区：仍然沿用“聚焦框中心点落在哪个人物热区”的判断方式 =====
const HOTSPOTS = [
  // 新增：左侧拉布人物区域原来没有发型弹出，替换为高髻垂鬓式。
  // 只补原空白热区，不覆盖原有双鬟髻热区。
  { key:"leftChuibinBlue", label:"高髻垂鬓式人物", min:0.000, max:0.074, card:()=>leftChuibinCard, status:"高髻垂鬓式正面图显现5秒" },

  // 左侧矮小女孩/相关组合 → 双鬟髻
  { key:"shuangluan", label:"双鬟髻人物", min:0.075, max:0.180, card:()=>shuangluanCard, status:"双鬟髻正面图显现5秒" },

  // 新增：左侧白衣小孩/拉布区域右半段原来无发型弹出，补充高髻垂鬓式。
  { key:"leftChuibinChild", label:"高髻垂鬓式人物", min:0.181, max:0.300, card:()=>leftChuibinCard, status:"高髻垂鬓式正面图显现5秒" },

  // 中间拿扇子的蓝衣女生 → 双环髻。只有这一个女生触发双环髻。
  { key:"shuanghuan", label:"双环髻人物", min:0.340, max:0.425, card:()=>centerCard, status:"双环髻正面图显现5秒" },

  // 中间白衣正面坐姿女子 + 背向坐姿女子 → 双鬟高髻
  { key:"middleHair", label:"双鬟高髻人物", min:0.430, max:0.660, card:()=>middleHairCard, status:"双鬟高髻正面图显现5秒" },

  // 右侧人物组 → 高髻
  { key:"gaoji", label:"右侧高髻人物组", min:0.720, max:1.000, card:()=>gaojiCard, status:"高髻正面图显现5秒" }
];

// ===== 本版新增：第一片段右侧“站立女子 / 弯腰小孩”触发双鬟垂髻 =====
// 只要长方形聚焦框较明显地覆盖这组人物中的任意一个，优先弹出 shuanghuan_chuibin_ui.png。
// 注意：这里是“双鬟垂髻”，不是“双环髻”，不占用原 center_ui.png。
const PRIORITY_HOTSPOTS = [
  {
    key:"firstPanelTwoPeopleShuanghuan",
    label:"第一片段中部两人·双环髻",

    // 新增：第一片段中部白衣小孩/橙裙女子任意一人进入聚焦框，即优先触发“双环髻”。
    // 这里放在“左侧蓝衣女子”和“双鬟垂髻人物组”之前，避免被其它宽容错热区抢先命中。
    min:0.100,
    max:0.235,

    card:()=>centerCard,
    status:"双环髻正面图显现5秒",
    dwellMs:1000,
    graceMs:900,
    tolerant:true,
    overlapNeed:0.065
  },
  {
    key:"leftChuibinBlue",
    label:"蓝衣持布女子·高髻垂鬓",

    // 只要长方形聚焦框碰到左侧蓝衣女子的衣袖、手部或衣服边缘，就优先触发高髻垂鬓。
    // 这个优先区用于解决“只出现一点蓝衣也要弹出对应发型和语音”的演示需求。
    min:0.000,
    max:0.175,

    card:()=>leftChuibinCard,
    status:"高髻垂鬓式正面图显现5秒",
    dwellMs:1000,
    graceMs:900,
    tolerant:true,
    overlapNeed:0.010
  },
  {
    key:"firstPanelPairShuanghuanChuibin",
    label:"第一片段右侧人物·双鬟垂髻",

    // 本次只增强这一组人物：粉衣小孩 / 白衣女子。
    // 触发区后移并放宽，避免压到前面新增的“双环髻两人触发区”。
    // 聚焦框只要扫到人物、衣服或手部附近，就能进入计时。
    min:0.220,
    max:0.390,

    card:()=>shuanghuanChuibinCard,
    status:"双鬟垂髻正面图显现5秒",

    // 双鬟垂髻单独提高灵敏度：扫过约0.35秒即可触发；离开热区后保留1.5秒容错。
    dwellMs:350,
    graceMs:1500,
    tolerant:true,
    overlapNeed:0.006
  }
];

function clamp(v,min,max){
  return Math.max(min, Math.min(max, v));
}

function fullEdgeReach(x){
  if(x < 0.28){ x = x * 0.55; }
  if(x > 0.72){ x = 1 - ((1 - x) * 0.55); }
  if(x < 0.10){ x = 0.0; }
  if(x > 0.90){ x = 1.0; }
  return x;
}

function updateFocusRect(x){
  const rect = stage.getBoundingClientRect();
  const rectWidth = rect.width * FOCUS_WIDTH_RATIO;
  const maxLeft = rect.width - rectWidth;
  const leftPx = x * maxLeft;
  focusRect.style.left = `${leftPx}px`;

  const clipRight = rect.width - leftPx - rectWidth;
  dynamicVideo.style.clipPath = `inset(0 ${clipRight}px 0 ${leftPx}px)`;
}

function getFocusRange(){
  const left = displayX * (1 - FOCUS_WIDTH_RATIO);
  const right = left + FOCUS_WIDTH_RATIO;
  const center = left + FOCUS_WIDTH_RATIO / 2;
  return { left, right, center };
}

function overlapWidth(aLeft, aRight, bLeft, bRight){
  return Math.max(0, Math.min(aRight, bRight) - Math.max(aLeft, bLeft));
}

function getHit(){
  const range = getFocusRange();

  // 本次只修正中间这两个人的归属：
  // 聚焦框只要扫到蓝衣持扇人物或白衣正面人物区域，就优先并且只触发“双鬟高髻”。
  // 该判断放在“双鬟垂髻”宽容错热区之前，避免双鬟垂髻抢触发。
  const middleHairCore = HOTSPOTS.find(item => item.key === "middleHair");
  if(middleHairCore){
    const middleOnlyMin = 0.300;
    const middleOnlyMax = middleHairCore.max;
    const centerHit = range.center >= middleOnlyMin && range.center <= middleOnlyMax;
    const frameHit = overlapWidth(range.left, range.right, middleOnlyMin, middleOnlyMax) >= 0.018;
    if(centerHit || frameHit){
      return middleHairCore;
    }
  }

  // 保留原“双环髻”核心判断，但它不再覆盖上面两位中间人物。
  const shuanghuanCore = HOTSPOTS.find(item => item.key === "shuanghuan");
  if(shuanghuanCore && range.center >= 0.335 && range.center <= shuanghuanCore.max){
    return shuanghuanCore;
  }

  // 优先触发区：
  // 1）第一片段中部白衣小孩/橙裙女子：灵敏触发双环髻；
  // 2）左侧蓝衣持布女子：聚焦框只要碰到一点衣服/手部也触发高髻垂鬓；
  // 3）第一片段右侧人物组：保留双鬟垂髻容错，但不再压到“双环髻”人物区。
  for(const item of PRIORITY_HOTSPOTS){
    const centerHit = range.center >= item.min && range.center <= item.max;
    const needOverlap = item.overlapNeed || 0.035;
    const relaxedOverlap = overlapWidth(range.left, range.right, item.min, item.max) >= needOverlap;
    if(centerHit || relaxedOverlap){ return item; }
  }

  return HOTSPOTS.find(item => range.center >= item.min && range.center <= item.max) || null;
}

function getTargetByKey(key){
  return PRIORITY_HOTSPOTS.concat(HOTSPOTS).find(item => item.key === key) || null;
}

function irisRatio(lm, outerIdx, innerIdx, irisIdxs){
  const outer = lm[outerIdx];
  const inner = lm[innerIdx];
  const irisX = irisIdxs.map(i=>lm[i].x).reduce((a,b)=>a+b,0) / irisIdxs.length;
  const minX = Math.min(outer.x, inner.x);
  const maxX = Math.max(outer.x, inner.x);
  const w = maxX - minX;
  if(w <= 0.0001) return null;
  return (irisX - minX) / w;
}

function clearAllCards(){
  [leftCard, rightCard, centerCard, gaojiCard, middleHairCard, leftChuibinCard, shuanghuanChuibinCard, shuangluanCard].forEach(card=>{
    if(card){
      card.classList.remove("show");
      card.classList.remove("back-mode");
    }
  });
}

function resetDwell(message){
  currentTargetKey = null;
  dwellStart = performance.now();
  dwellText.textContent = "0.0s";
  if(message){ statusText.textContent = message; }
}

function showFrontCard(hit){
  if(activeCard){ return; }

  const card = hit.card();
  if(!card){ return; }

  clearAllCards();
  activeCard = card;
  card.classList.remove("back-mode");
  card.classList.add("show");

  statusText.textContent = hit.status;
  directionText.textContent = hit.label;
  dwellText.textContent = "2.0s";
  if(blinkText){ blinkText.textContent = "正面5秒"; }

  // 发型图弹出时同步播放对应语音；展示时长仍保持原程序的5秒。
  // 双鬟垂髻音频较长时，不在5秒处强行截断，等待播放完再收起。
  const narration = playNarrationForKey(hit.key);

  function finishCard(){
    clearAllCards();
    activeCard = null;
    stopNarration();
    fadeBGM(BGM_NORMAL_VOLUME);
    hardCooldownUntil = performance.now() + 700;
    resetDwell("正面图已收起，请重新凝视2秒");
  }

  clearTimeout(activeTimer);
  activeTimer = setTimeout(()=>{
    if(hit.key === "firstPanelPairShuanghuanChuibin" && narration && !narration.ended && !narration.paused){
      statusText.textContent = "双鬟垂髻语音播放中，播放完自动收起";
      narration.addEventListener("ended", finishCard, { once:true });
      return;
    }
    finishCard();
  }, FRONT_SHOW_MS);
}

function updateTarget(rawHit){
  const now = performance.now();
  let hit = rawHit;

  if(activeCard){
    statusText.textContent = "正面图展示中";
    return;
  }

  if(now < hardCooldownUntil){
    currentTargetKey = null;
    dwellStart = now;
    directionText.textContent = "冷却清空";
    dwellText.textContent = "0.0s";
    statusText.textContent = "正在清空上一轮状态";
    return;
  }

  // 如果当前正在凝视“双鬟垂髻”人物组，允许聚焦框短暂左右飘出热区。
  // 这样不会因为摄像头识别抖动，把 2 秒计时反复重置成 0.4 秒。
  const currentTarget = getTargetByKey(currentTargetKey);
  if(rawHit && rawHit.key === "middleHair"){
    hit = rawHit;
  }else if(rawHit && rawHit.tolerant){
    lastTolerantSeenAt = now;
  }else if(currentTarget && currentTarget.tolerant){
    const graceMs = currentTarget.graceMs || 0;
    if(now - lastTolerantSeenAt <= graceMs){
      hit = currentTarget;
    }
  }

  if(!hit){
    currentTargetKey = null;
    dwellStart = now;
    directionText.textContent = "未命中人物";
    dwellText.textContent = "0.0s";
    statusText.textContent = running ? "追踪中" : "等待启动";
    return;
  }

  if(currentTargetKey !== hit.key){
    currentTargetKey = hit.key;
    dwellStart = now;
    if(hit.tolerant){ lastTolerantSeenAt = now; }
  }

  const dwell = now - dwellStart;
  const needDwell = hit.dwellMs || DWELL_MS;
  directionText.textContent = hit.label;
  dwellText.textContent = (dwell / 1000).toFixed(1) + "s";
  statusText.textContent = hit.tolerant
    ? `凝视${hit.label}，已开启灵敏容错，满${(needDwell/1000).toFixed(1)}秒后显示正面图`
    : `凝视${hit.label}，满2秒后显示正面图`;

  if(dwell >= needDwell){
    showFrontCard(hit);
  }
}
function onResults(results){
  if(!results.multiFaceLandmarks || results.multiFaceLandmarks.length === 0){
    return;
  }

  const lm = results.multiFaceLandmarks[0];
  const leftEye = irisRatio(lm,33,133,[468,469,470,471,472]);
  const rightEye = irisRatio(lm,362,263,[473,474,475,476,477]);

  if(leftEye == null || rightEye == null){ return; }

  const rawX = 1 - ((leftEye + rightEye) / 2);
  let mapped = 0.5 + Math.tanh((rawX - centerX) * 14) * 0.49;
  mapped = fullEdgeReach(mapped);
  mapped = clamp(mapped, 0, 1);

  const smoothFactor = 0.32;
  displayX += (mapped - displayX) * smoothFactor;

  const hit = getHit();
  updateTarget(hit);
}

function setupFaceMesh(){
  faceMesh = new FaceMesh({
    locateFile:(file)=>`https://cdn.jsdelivr.net/npm/@mediapipe/face_mesh/${file}`
  });

  faceMesh.setOptions({
    maxNumFaces:1,
    refineLandmarks:true,
    minDetectionConfidence:0.55,
    minTrackingConfidence:0.55
  });

  faceMesh.onResults(onResults);
}

async function processFrame(){
  if(!running) return;

  const now = performance.now();
  if(!window.__lastFaceMeshTime) window.__lastFaceMeshTime = 0;

  if(now - window.__lastFaceMeshTime > 33){
    window.__lastFaceMeshTime = now;
    try{
      await faceMesh.send({image:cameraVideo});
    }catch(e){
      console.warn(e);
    }
  }

  requestAnimationFrame(processFrame);
}

async function startCamera(){
  try{
    setupFaceMesh();

    const stream = await navigator.mediaDevices.getUserMedia({
      video:true,
      audio:false
    });

    cameraVideo.srcObject = stream;
    await cameraVideo.play();

    running = true;
    camDot.className = "on";
    camLabel.textContent = "摄像头运行中";
    statusText.textContent = "请点击中心校准";
    if(blinkText){ blinkText.textContent = "正面5秒"; }

    processFrame();
    calibrateBtn.disabled = false;
  }catch(err){
    console.error(err);
    statusText.textContent = "摄像头启动失败";
  }
}

function calibrateCenter(){
  const samples = [];
  statusText.textContent = "请看屏幕中心";

  const collect = setInterval(()=>{
    samples.push(displayX);
  },60);

  setTimeout(()=>{
    clearInterval(collect);
    if(samples.length){
      centerX = samples.reduce((a,b)=>a+b,0) / samples.length;
    }
    statusText.textContent = "校准完成";
  },3000);
}

startBtn.addEventListener("click",()=>{startBGM();startCamera();});
calibrateBtn.addEventListener("click",calibrateCenter);

updateFocusRect(0.5);

function smoothRender(){
  visualX += (displayX - visualX) * 0.28;
  updateFocusRect(visualX);
  requestAnimationFrame(smoothRender);
}
requestAnimationFrame(smoothRender);
