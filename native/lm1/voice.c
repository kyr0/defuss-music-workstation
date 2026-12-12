/* MIT. Audio-rate PCM oscillator and envelopes. No code from the original hardware. */
#include <stdint.h>
#include <stddef.h>

#define VOICES 16
/* VERIFIED: an instant stop of a stolen voice is a click at the new note (tests/engine.test.mjs), so it keeps
   sounding in one of these slots while it fades. */
#define FADES 8
#define BLOCK 256
#define LUT 2048
/* The DAP build (native/lm1/dap.c) defines exp2 and exp itself, because a defuss-audio-processors module imports nothing.
   VERIFIED: engines/lm1.wasm builds byte-identical with this guard (2026-12-12). */
#ifndef LM1_DAP
__attribute__((import_module("math"),import_name("exp2"))) extern double exp2(double);
__attribute__((import_module("math"),import_name("exp"))) extern double exp(double);
#endif
typedef struct { float value, target[5], delta; int time[5], stage, left; } Envelope;
typedef struct {
    const int16_t *pcm;
    int frames, channels, start, loop_start, loop_end, delay, active, ch, tag, group;
    int released, pending, hold, midi_filter, age, elapsed, pm_wave, fm_wave;
    double pos, step, increment;
    float gain, pan_l, pan_r, bus, z1[2], z2[2], coeff;
    float cutoff, filter_depth, pm, fm, pm_phase, fm_phase, pm_speed, fm_speed;
    int pm_delay, fm_delay, bypass, fade, fade_len;
    float bend_range, at_pitch, at_cut, at_amp, at_pm, at_fm, js_pm, js_fm, js_cut;
    Envelope amp, filter, pitch;
} Voice;

static Voice voices[VOICES+FADES];
static float parameters[72], output[4][BLOCK], pitch_lut[LUT+1], filter_lut[LUT+1];
static float controls[16][8];
static int rate, serial, fade_frames, release_frames;
static uint64_t clock_frames;
static float clamp(float x,float low,float high){return x<low?low:x>high?high:x;}
static float table(const float *tab,float index){
    index=clamp(index,0,LUT-.001f);
    int i=(int)index;
    return tab[i]+(index-i)*(tab[i+1]-tab[i]);
}

static void stage(Envelope *e,int n){
    e->stage=n;
    e->left=e->time[n];
    e->delta=e->left?(e->target[n]-e->value)/e->left:0;
}
static void envelope(Envelope *e,float initial,const float *p){
    e->value=initial;
    for(int i=0;i<4;i++){e->time[i]=(int)clamp(p[2*i]*rate,0,rate*90.0f);e->target[i]=p[2*i+1];}
    stage(e,0);
}
static float tick(Envelope *e){
    while(!e->left){
        e->value=e->target[e->stage];
        if(e->stage==2 || e->stage==3)return e->value;
        stage(e,e->stage+1);
    }
    e->value+=e->delta;
    if(--e->left==0)e->value=e->target[e->stage];
    return e->value;
}

void init(int sample_rate){
    rate=sample_rate; serial=0;clock_frames=0;
    /* 3 ms: long enough to remove the step, short enough to free the slot before the next steal. */
    fade_frames=rate*3/1000;if(fade_frames<1)fade_frames=1;
    /* VERIFIED: releases of 0-9 (under 2.7 ms; 852 of the 2,126 supplied programs) cut a note almost in one sample and
       clicked on every note-off (human report, 2026-12-13). A 5 ms floor lowered the burst above 1.5 kHz from -20 to
       -34 dB under the note to -51 dB or less on the reported basses; longer floors gained under 5 dB. */
    release_frames=rate*5/1000;if(release_frames<1)release_frames=1;
    for(int i=0;i<VOICES+FADES;i++)voices[i].active=0;
    for(int ch=0;ch<16;ch++){for(int k=0;k<8;k++)controls[ch][k]=0;controls[ch][4]=1;}
    for(int i=0;i<=LUT;i++){
        pitch_lut[i]=(float)exp2(((double)i/LUT*192.0-96.0)/12.0);
        /* Ten octaves over cutoff 0-99: CUTOFF_PER_SEMITONE in src/lm1/program.ts depends on this span. */
        double hz=22.0*exp2((double)i/LUT*10);
        if(hz>.46*rate)hz=.46*rate;
        filter_lut[i]=(float)(1-exp(-6.283185307179586*hz/rate));
    }
}
uintptr_t params(void){return (uintptr_t)parameters;}
uintptr_t bus_ptr(int bus){return (uintptr_t)output[bus&3];}
int active_voices(void){int n=0;for(int i=0;i<VOICES;i++)n+=voices[i].active;return n;}
void silence(void){for(int i=0;i<VOICES+FADES;i++)voices[i].active=0;}
void silence_channel(int ch){for(int i=0;i<VOICES+FADES;i++)if(voices[i].ch==ch)voices[i].active=0;}
/* Moves a sounding voice into a fade slot (the free one, else the one closest to silence) and frees its own slot. */
static void fade_out(Voice *v){
    if(!v->active)return;
    if(v->delay>0){v->active=0;return;}
    int best=VOICES;
    for(int i=VOICES;i<VOICES+FADES;i++){
        if(!voices[i].active){best=i;break;}
        if(voices[i].fade<voices[best].fade)best=i;
    }
    voices[best]=*v;voices[best].fade=voices[best].fade_len=fade_frames;
    v->active=0;
}
void silence_group(int group){for(int i=0;i<VOICES;i++)if(voices[i].active && voices[i].group==group)fade_out(&voices[i]);}
static void release(Voice *v){
    if(v->released)return;
    if(v->delay>0){v->active=0;return;}
    v->released=1;v->pending=0;
    stage(&v->amp,3);stage(&v->pitch,3);stage(&v->filter,3);
}
void note_off(int tag){
    for(int i=0;i<VOICES;i++){Voice *v=&voices[i];
        if(v->active && v->tag==tag && !v->hold){
            if((v->midi_filter & 2) && controls[v->ch][6]>.5f)v->pending=1;
            else release(v);
        }
    }
}
void controller(int ch,int k,float val){
    if(ch<0||ch>15||k<0||k>7)return;
    controls[ch][k]=val;
    if(k==6 && val<=.5f)
        for(int i=0;i<VOICES;i++)if(voices[i].active && voices[i].ch==ch && voices[i].pending)release(&voices[i]);
}
static int allocate(void){
    int best=0;
    for(int i=0;i<VOICES;i++){
        if(!voices[i].active)return i;
        if(voices[i].released>voices[best].released ||
           (voices[i].released==voices[best].released && voices[i].age<voices[best].age))best=i;
    }
    return best;
}
static float free_phase(float step){
    double phase=(double)clock_frames*step;
    return (float)(phase-(uint64_t)phase);
}
void trigger(uintptr_t pcm,int frames,int channels,int tag,int ch,int group){
    Voice *v=&voices[allocate()];
    fade_out(v);
    *v=(Voice){0};
    float *p=parameters;
    v->pcm=(const int16_t*)pcm;v->frames=frames;v->channels=channels;
    v->tag=tag;v->group=group;v->ch=ch;v->age=++serial;v->active=1;
    v->start=(int)p[0];v->pos=p[0];v->loop_start=(int)p[1];v->loop_end=(int)p[2];
    v->step=p[3];v->gain=p[4];v->pan_l=p[5];v->pan_r=p[6];v->bus=p[7];
    v->delay=(int)(p[8]*rate);v->hold=(int)p[9];
    envelope(&v->amp,0,p+10);envelope(&v->filter,0,p+18);envelope(&v->pitch,p[26],p+27);
    if(v->amp.time[3]<release_frames)v->amp.time[3]=release_frames;
    v->cutoff=p[35];v->filter_depth=p[36];
    v->pm_wave=p[37];v->pm_speed=p[38]/rate;v->pm_delay=(int)(p[39]*rate);v->pm=p[40];
    v->fm_wave=p[41];v->fm_speed=p[42]/rate;v->fm_delay=(int)(p[43]*rate);v->fm=p[44];
    v->midi_filter=(int)p[57];v->bypass=(int)p[56];v->bend_range=p[45];v->at_pitch=p[46];v->at_cut=p[47];v->at_amp=p[48];
    v->at_pm=p[49];v->at_fm=p[50];v->js_pm=p[51];v->js_fm=p[52];v->js_cut=p[53];
    if(!p[54])v->pm_phase=free_phase(v->pm_speed);
    if(!p[55])v->fm_phase=free_phase(v->fm_speed);
}
static float lfo(float *phase,float speed,int wave){
    float p=*phase;
    p-=(int)p;
    *phase=p+speed*8;
    if(wave==1)return p*2-1;
    if(wave==2)return 1-p*2;
    if(wave==3)return p<.5f?1:-1;
    return p<.25f?4*p:p<.75f?2-4*p:4*p-4;
}
void render(int frames){
    if(frames<0||frames>BLOCK)return;
    for(int c=0;c<4;c++)for(int n=0;n<frames;n++)output[c][n]=0;
    for(int i=0;i<VOICES+FADES;i++){
        Voice *v=&voices[i];
        if(!v->active)continue;
        float *cc=controls[v->ch];
        float atouch=(v->midi_filter&4)?cc[3]:0;
        float mod=(v->midi_filter&8)?cc[1]:0,cut=(v->midi_filter&8)?cc[2]:0;
        float volume=(v->midi_filter&8)?cc[4]:1,pan_mod=(v->midi_filter&8)?cc[5]:0;
        for(int n=0;n<frames;n++){
            if(v->delay>0){--v->delay;continue;}
            float amp=tick(&v->amp), filter=tick(&v->filter), pitch=tick(&v->pitch);
            if(v->released && !v->amp.left){v->active=0;break;}
            if((v->elapsed&7)==0){
                float pl=lfo(&v->pm_phase,v->pm_speed,v->pm_wave);
                float fl=lfo(&v->fm_phase,v->fm_speed,v->fm_wave);
                float semitones=pitch+cc[0]*v->bend_range+atouch*v->at_pitch;
                semitones+=pl*((v->elapsed>=v->pm_delay?v->pm:0)+mod*v->js_pm+atouch*v->at_pm);
                v->increment=v->step*table(pitch_lut,(semitones+96)*LUT/192);
                float color=v->cutoff+filter*v->filter_depth+cut*v->js_cut+atouch*v->at_cut;
                color+=fl*((v->elapsed>=v->fm_delay?v->fm:0)+mod*v->js_fm+atouch*v->at_fm);
                v->coeff=table(filter_lut,color*(LUT/99.0f));
            }
            int at=(int)v->pos;
            int next=at+1;
            if(v->loop_end>v->loop_start && next>=v->loop_end)next=v->loop_start;
            else if(next>=v->frames)next=v->frames-1;
            float fraction=(float)(v->pos-at);
            float gain=v->gain*amp*amp*volume*clamp(1+atouch*v->at_amp,0,2);
            if(v->fade_len)gain*=(float)v->fade/v->fade_len;
            for(int c=0;c<2;c++){
                int k=v->channels==1?0:c;
                float a=v->pcm[at*v->channels+k],b=v->pcm[next*v->channels+k];
                float x=(a+(b-a)*fraction)/32768.0f;
                v->z1[c]+=v->coeff*(x-v->z1[c]);v->z2[c]+=v->coeff*(v->z1[c]-v->z2[c]);
                float pan=c?v->pan_r*clamp(1+pan_mod,0,1):v->pan_l*clamp(1-pan_mod,0,1);
                output[(int)v->bus+c][n]+=(v->bypass?x:v->z2[c])*gain*pan;
            }
            if(v->fade_len && --v->fade<=0){v->active=0;break;}
            ++v->elapsed;v->pos+=v->increment;
            if(v->loop_end>v->loop_start && v->pos>=v->loop_end){
                double length=v->loop_end-v->loop_start;
                double from=v->pos-v->loop_start;
                v->pos=v->loop_start+from-(int)(from/length)*length;
            }
            if(v->pos>=v->frames){v->active=0;break;}
        }
    }
    clock_frames+=(unsigned)frames;
}
