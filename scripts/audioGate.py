# -*- coding: utf-8 -*-
"""audioGate.py - T-008 audio hard gate (objective metrics). 2026-12-24
Checks per T-007 shot: digital clipping, peak ceiling, near-silent/too-quiet dialogue, hiss/noise ratio.
Outputs T-008/audioGate_<stage>.json; verdict PASS only if no shot FAIL."""
import os, sys, json, glob, subprocess, tempfile, wave, argparse
import numpy as np
ap=argparse.ArgumentParser(); ap.add_argument("--folder",required=True); ap.add_argument("--stage",default="first"); a=ap.parse_args()
b=a.folder; t7=os.path.join(b,"T-007")
q=os.path.join(t7,"shotQueue.json"); codes=[]
if os.path.exists(q):
    d=json.load(open(q,encoding="utf-8-sig"))
    for it in d.get("items",d if isinstance(d,list) else []):
        c=it.get("code")
        if c and os.path.exists(os.path.join(t7,c+".mp4")): codes.append(c)
if not codes:
    codes=sorted(os.path.basename(p)[:-4] for p in glob.glob(os.path.join(t7,"[AB][0-9]*.mp4")))
CLIP_TH=0.97; PEAK_MAX=-0.5; SPEECH_P90_MIN=-18.0; MED_MIN=-35.0; HF_MAX=20.0
res=[]; anyfail=False
for c in codes:
    p=os.path.join(t7,c+".mp4"); tmp=os.path.join(tempfile.gettempdir(),"ag_%s.wav"%c)
    subprocess.run(["ffmpeg","-y","-v","error","-i",p,"-ac","1","-ar","48000",tmp],check=True)
    w=wave.open(tmp,"rb"); x=np.frombuffer(w.readframes(w.getnframes()),dtype=np.int16).astype(np.float32)/32768.0; w.close()
    fails=[]; warns=[]
    if len(x)<4800:
        fails.append("noAudioOrTooShort")
        res.append({"code":c,"verdict":"FAIL","fails":fails}); anyfail=True; print(c,"FAIL",fails); continue
    win=4800; n=len(x)//win
    rms=np.array([np.sqrt(np.mean(x[i*win:(i+1)*win]**2)+1e-12) for i in range(n)])
    db=20*np.log10(rms+1e-9); peak=20*np.log10(np.max(np.abs(x))+1e-9)
    clip=int(np.sum(np.abs(x)>=CLIP_TH))
    med=float(np.median(db)); p90=float(np.percentile(db,90)); p10=float(np.percentile(db,10))
    quiet=float(np.mean(db<-45)*100)
    seg=x[:min(len(x),48000*6)]*np.hanning(min(len(x),48000*6)); X=np.abs(np.fft.rfft(seg)); f=np.fft.rfftfreq(len(seg),1/48000); hf=float(X[f>6000].sum()/(X.sum()+1e-9)*100)
    if clip>0: fails.append("clipping:%d samples" % clip)
    if peak>PEAK_MAX: fails.append("peakTooHot:%.1fdB" % peak)
    if peak< -15.0: fails.append("nearSilent:peak%.1fdB/rmsMed%.1fdB" % (peak,med))
    if p90<SPEECH_P90_MIN: fails.append("dialogueTooQuiet:p90=%.1fdB" % p90)
    if med<MED_MIN: warns.append("sparseDialogue:rmsMedian%.1fdB (speech p90 %.1fdB)" % (med,p90))
    if hf>HF_MAX: fails.append("hissNoise:hf>6k=%.1f%%" % hf)
    if quiet>40: warns.append("longQuietWindows:%.0f%%<-45dB" % quiet)
    v="FAIL" if fails else "PASS"
    if fails: anyfail=True
    res.append({"code":c,"verdict":v,"fails":fails,"warnings":warns,"peakDb":round(peak,1),"rmsMedianDb":round(med,1),"rmsP90Db":round(p90,1),"rmsP10Db":round(float(p10),1),"quietPct":round(float(quiet),0),"hfPct":round(float(hf),1),"clipSamples":int(clip)})
    print("%-3s %-4s peak=%5.1f med=%5.1f p90=%5.1f hf=%4.1f%% clip=%d %s" % (c,v,peak,med,p90,hf,clip,";".join(fails)))
out={"stage":a.stage,"verdict":"PASS" if not anyfail else "FAIL","thresholds":{"clipCeil":CLIP_TH,"peakMaxDb":PEAK_MAX,"speechP90MinDb":SPEECH_P90_MIN,"rmsMedianMinDb":MED_MIN,"hfRatioMaxPct":HF_MAX},"shots":res}
json.dump(out,open(os.path.join(b,"T-008","audioGate_%s.json"%a.stage),"w",encoding="utf-8"),ensure_ascii=False,indent=2,default=float)
print("[audioGate] overall",out["verdict"],"->",os.path.join(b,"T-008","audioGate_%s.json"%a.stage))



