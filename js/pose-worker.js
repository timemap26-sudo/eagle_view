// 在背景執行緒跑姿勢辨識，畫面才不會卡
import { startPose } from './pose.js';

const detect = startPose((data) => postMessage(data));
onmessage = ({ data }) => detect(data);
