import {clamp,signed,type Effect,type Routing} from './program';
export const effectNames=['Dry','Hall 1','Hall 2','Hall 3','Room 1','Room 2','Live stage','Early reflections 1',
 'Early reflections 2','Early reflections 3','Stereo delay','Cross delay','Stereo chorus 1','Stereo chorus 2',
 'Flanger 1','Flanger 2','Phaser 1','Phaser 2','Tremolo 1','Tremolo 2','Three-band EQ','Overdrive',
 'Distortion','Exciter','Symphonic ensemble','Rotary speaker','Delay / hall','Delay / room',
 'Delay / early reflections','Delay / delay','Delay / chorus','Delay / flanger','Delay / phaser','Delay / tremolo'];

class Line{
  data:Float32Array; pos=0;
  constructor(size:number){this.data=new Float32Array(Math.max(3,Math.ceil(size)+2));}
  read(delay:number){
    const len=this.data.length;
    let at=this.pos-clamp(delay,1,len-2);
    if(at<0)at+=len;
    // VERIFIED: a position a rounding error below zero wraps to exactly len; reading data[len] gave NaN, which the feedback
    // paths then kept for good on that channel.
    const whole=Math.floor(at),i=whole%len,f=at-whole;
    return this.data[i]+(this.data[(i+1)%len]-this.data[i])*f;
  }
  write(x:number){this.data[this.pos]=x;if(++this.pos===this.data.length)this.pos=0;}
}
class Network{
  lines:Line[]; lengths:number[]; damp=new Float64Array(4); gains:number[]; smooth:number;
  constructor(rate:number,size:number,rt:number,damping:number){
    this.lengths=[.0311,.0377,.0437,.0529].map(t=>Math.max(3,Math.round(t*size*rate)));
    this.lines=this.lengths.map(n=>new Line(n));
    this.gains=this.lengths.map(n=>Math.exp(-6.907755*n/(rate*rt)));
    this.smooth=1-Math.exp(-2*Math.PI*(1700+(1-damping)*10500)/rate);
  }
  tick(x:number,side:number){
    let sum=0;
    for(let i=0;i<4;i++){const y=this.lines[i].read(this.lengths[i]);this.damp[i]+=this.smooth*(y-this.damp[i]);sum+=this.damp[i];}
    for(let i=0;i<4;i++)this.lines[i].write(x*(i&1?-.53:.65)+this.gains[i]*(sum*.5-this.damp[i]));
    return .48*(this.damp[side]+this.damp[2]-this.damp[3]);
  }
}
class Unit{
  id:number; d:Uint8Array; line:Line; net?:Network;
  state=new Float64Array(6); rate:number; side:number;
  /** The raw delay-line output, before the EQ: the other channel's cross feedback. */
  echo=0;
  phase:number; phase2:number; speed:number; smooth=0; low=0; mid=0; feedback=0; lcoef:number;hcoef:number; bassGain:number; trebleGain:number;
  eqB0=1;eqB1=0;eqB2=0;eqA1=0;eqA2=0;eqZ1=0;eqZ2=0;
  constructor(id:number,d:Uint8Array,rate:number,side:number){
    this.id=id;this.d=d;this.rate=rate;this.side=side;
    this.line=new Line(rate*(id>=7&&id<=9?1.02:id===10||id===11||id<=6?.86:.09));
    this.phase=side&&(d[2]&2)?Math.PI:0;
    // VERIFIED: the ensemble's second tap turns 1.61 times as fast on its own phase; as 1.61 times the first phase it
    // jumped when that phase wrapped, every 1.39 s, and clicked (human report 2026-12-13, Tartarus).
    this.phase2=this.phase*1.61;
    const speed=d[1]??0;
    this.speed=2*Math.PI/rate*(speed<100?.03*(speed+1):speed<200?3.1+(speed-100)*.1:14+speed-200);
    if(id===24)this.speed=2*Math.PI*.72/rate;
    if(id===25)this.speed=2*Math.PI*(.7+clamp(d[0]/99,0,1)*5.4)*2**(signed(d[2])/24)/rate;
    if(id>=1&&id<=6)this.net=new Network(rate,([1,1.04,1.13,1.31,.65,.79,.92][id])*(side?1.037:1),
      clamp(.2+.1*d[0],.2,9.9),clamp(d[2]/99,0,1));
    const lows=id===20?[250,500,1000][d[4]]??500:360;
    const highs=id===20?[1000,2000,4000][d[5]]??2000:3200;
    const eqBoth=id<=15||id===18||id===19||id===20||id===21||id===23;
    this.trebleGain=eqBoth?10**(clamp(signed(d[6]),-12,12)/20):1;
    this.bassGain=eqBoth||id===22?10**(clamp(signed(d[7]),-12,12)/20):1;
    if(id===20||id===21){
      const mid=[500,1000,2000][d[0]]??1000;
      const w=2*Math.PI*mid/rate,alpha=Math.sin(w)/Math.SQRT2;
      const A=10**(clamp(signed(d[1]),-12,12)/40),a0=1+alpha/A;
      this.eqB0=(1+alpha*A)/a0;this.eqB1=-2*Math.cos(w)/a0;this.eqB2=(1-alpha*A)/a0;
      this.eqA1=this.eqB1;this.eqA2=(1-alpha/A)/a0;
    }
    this.lcoef=1-Math.exp(-2*Math.PI*lows/rate);this.hcoef=1-Math.exp(-2*Math.PI*highs/rate);
  }
  process(x:number,otherDelay:number){
    const id=this.id,d=this.d,rate=this.rate;
    if(id===0||id>25)return x;
    let y=x;
    this.phase+=this.speed;if(this.phase>2*Math.PI)this.phase-=2*Math.PI;
    const phi=this.phase,tri=2/Math.PI*Math.asin(Math.sin(phi));
    const mod=(d[2]&1)?tri:Math.sin(phi);
    if(id<=6){
      const pre=rate*.001*d[3],source=pre>0?this.line.read(pre):x;
      const early=this.line.read(pre+rate*(this.side?.019:.013));
      this.line.write(x);y=this.net!.tick(source,this.side)+early*d[4]/125;
    }else if(id<=9){
      const delay=(.1+.01*clamp(d[0],0,70))*rate,pre=.001*d[1]*rate;
      // The first reflection occurs at pre-delay. Type III builds towards its last taps.
      y=(pre?this.line.read(pre):x)*(id===9?.11:id===8?.34:.52);
      for(let j=1;j<=7;j++){
        const spread=(j+(this.side?.11:0))/7.2;
        const magnitude=id===8?.25:id===9?.09+.038*j:.39/(1+j*.42);
        y+=this.line.read(pre+delay*spread)*magnitude*(j%3===0?-1:1);
      }
      this.line.write(x);
    }else if(id<=11){
      const offset=this.side?4:0;
      const ms=clamp(d[offset]+256*d[offset+1],0,500);
      y=ms===0?x:this.line.read(ms*.001*rate);this.echo=y;
      // VERIFIED: the manual's block diagram equalizes before the delay, so the feedback excludes the EQ. Feeding back
      // the equalized output put up to +12 dB inside the loop and grew to Infinity (programs Faehrleid, D-Techno x).
      const feedback=id===11?otherDelay:y;
      this.smooth+=(1-.96*clamp(d[3]/99,0,1))*(feedback-this.smooth);
      this.line.write(x+this.smooth*clamp(signed(d[2])/100,-.97,.97));
    }else if(id<=15||id===24||id===25){
      const flange=id===14||id===15;
      const depth=d[0]/99;
      const center=flange?.0006+.000045*d[4]:id===25?.003:.009+.00012*d[4];
      const width=(flange?.00055:Math.min(.005,center*.7))*depth;
      const v=this.line.read(rate*(center+width*mod));
      if(id===24){
        this.phase2+=this.speed*1.61;if(this.phase2>2*Math.PI)this.phase2-=2*Math.PI;
        y=(v+this.line.read(rate*(.018+.003*Math.sin(this.phase2+2))))*.6;
      }
      else if(id===25)y=v*(.75+.25*Math.sin(phi+(this.side?Math.PI:0)));
      else y=v;
      this.line.write(x+(flange?clamp(signed(d[3])/100,-.96,.96)*v:0));
    }else if(id<=17){
      let z=x+this.feedback*clamp(signed(d[3])/100,-.92,.92);
      const f=clamp(200+24*d[4]+(1+mod)*d[0]*12,20,rate*.38);
      const a=(1-Math.tan(Math.PI*f/rate))/(1+Math.tan(Math.PI*f/rate));
      for(let j=0;j<(id===16?4:6);j++){const v=-a*z+this.state[j];this.state[j]=z+a*v;z=v;}
      this.feedback=z;y=(x+z)*.5;
    }else if(id<=19)y=x*(1-clamp(d[0]/99,0,1)*(.5+.5*mod));
    else if(id===21||id===22){
      const drive=1+d[2]*(id===21?.09:.27);
      y=Math.tanh(x*drive)*(d[3]/99);
    }else if(id===23){
      this.smooth+=.1*(x-this.smooth);const high=x-this.smooth;
      y=x+(Math.tanh(high*(3+d[1]))-high)*signed(d[0])/100;
    }
    if(id===20||id===21){
      const eq=this.eqB0*y+this.eqZ1;
      this.eqZ1=this.eqB1*y-this.eqA1*eq+this.eqZ2;
      this.eqZ2=this.eqB2*y-this.eqA2*eq;y=eq;
    }
    this.low+=this.lcoef*(y-this.low);this.mid+=this.hcoef*(y-this.mid);
    return this.low*this.bassGain+(this.mid-this.low)+(y-this.mid)*this.trebleGain;
  }
}
class Slot{
  units:Unit[]; spec:Effect; left=0;right=0;
  constructor(s:Effect,rate:number){
    this.spec=s;
    if(s.id<26||s.id>33)this.units=[new Unit(s.id,s.data,rate,0),new Unit(s.id,s.data,rate,1)];
    else{
      const second=[1,4,7,10,12,14,16,18][s.id-26],p=s.data.slice(4);
      const right=new Uint8Array(8);right.set(p);
      if(second===10){right[4]=p[0];right[5]=p[1];}
      if(second===16){right[3]=p[2];}
      if(second===18){right[3]=p[2];}
      this.units=[new Unit(10,s.data,rate,0),new Unit(second,right,rate,1)];
    }
  }
  tick(l:number,r:number){
    const [u,v]=this.units,fromL=u.echo,fromR=v.echo;
    const wl=u.process(l,fromR),wr=v.process(r,fromL);
    this.left=l+(wl-l)*this.spec.mix[0];this.right=r+(wr-r)*this.spec.mix[1];
  }
}
export class EffectRack{
  a:Slot;b:Slot; serial:boolean; gains:number[]; bypass=false;
  constructor(readonly route:Routing,rate:number){
    this.a=new Slot(route.slots[0],rate);this.b=new Slot(route.slots[1],rate);this.serial=route.serial;
    this.gains=route.returns.flatMap(n=>n===0?[0,0]:[clamp((n-1)/100,0,1),clamp((101-n)/100,0,1)]);
  }
  process(b:Float32Array[],n:number){
    const g=this.gains;
    for(let i=0;i<n;i++){
      const l=b[0][i],r=b[1][i],c=b[2][i],d=b[3][i];
      if(this.bypass){b[0][i]=l+c*g[0]+d*g[2];b[1][i]=r+c*g[1]+d*g[3];continue;}
      this.a.tick(l,r);
      if(this.serial){this.b.tick(this.a.left+c*g[0]+d*g[2],this.a.right+c*g[1]+d*g[3]);b[0][i]=this.b.left;b[1][i]=this.b.right;}
      else {this.b.tick(c,d);b[0][i]=this.a.left+this.b.left*g[0]+this.b.right*g[2];
        b[1][i]=this.a.right+this.b.left*g[1]+this.b.right*g[3];b[2][i]=this.b.left;b[3][i]=this.b.right;}
    }
  }
}
