// Standalone reference. Integrate the readout pole simultaneously with motion.
// After switching, differentiate C(x)*V and solve for terminal voltage directly.
// Binary stdout is a stream of little-endian uint32_t phase masks.
#include <algorithm>
#include <array>
#include <cmath>
#include <cstdint>
#include <cstdio>
#include <iostream>
#include <stdexcept>
#include <string>
#include <vector>
#ifdef _WIN32
#include <fcntl.h>
#include <io.h>
#endif

namespace {
constexpr int ticks=512, horizon=12*ticks;
constexpr double cycle=6.28318530717958647693, limit=0.8;
constexpr double field_factor=4.0/27.0;
using Row=std::array<uint32_t,85>;
struct State { double u,v,w; };
inline State operator+(State a,State b){ return {a.u+b.u,a.v+b.v,a.w+b.w}; }
inline State operator*(double d,State a){ return {d*a.u,d*a.v,d*a.w}; }

// Fifth-order Cash-Karp formula. Each interval ends on a submultiple
// of a sampling tick, so an interval cannot span the end of a ramp.
template<typename F>
inline State advance(State y,double t,double dt,const F& f){
  const State a=dt*f(t,y);
  const State b=dt*f(t+dt/5,y+(1./5)*a);
  const State c=dt*f(t+dt*3/10,y+(3./40)*a+(9./40)*b);
  const State d=dt*f(t+dt*3/5,y+(3./10)*a+(-9./10)*b+(6./5)*c);
  const State e=dt*f(t+dt,y+(-11./54)*a+2.5*b+(-70./27)*c+(35./27)*d);
  const State g=dt*f(t+dt*7/8,y+(1631./55296)*a+(175./512)*b+
    (575./13824)*c+(44275./110592)*d+(253./4096)*e);
  return y+(37./378)*a+(250./621)*c+(125./594)*d+(512./1771)*g;
}
template<typename F>
inline bool reaches(State y,State z,double t,double dt,const F& f){
  if(z.u>=limit)return true;
  if(y.v<=0 || z.v>=0)return false;
  // Check a turning point even when both step endpoints lie below the stop.
  double a=0,b=dt;
  for(int j=0;j<32;j++){
    double m=(a+b)/2;
    State middle=advance(y,t,m,f);
    if(middle.u>=limit)return true;
    if(middle.v>0)a=m;else b=m;
  }
  return advance(y,t,b,f).u>=limit;
}

struct Device {
  double level,drag,rise;
  int factor;
  double voltage(double t) const {
    return rise==0 || t>=rise ? level : level*t/rise;
  }
  State driven(double t,State y) const {
    const double c=1/(1-y.u),field=voltage(t)*c;
    return {y.v,field_factor*field*field-y.u-drag*y.v,(c+.25)/1.25-y.w};
  }
  bool controlled(State y,int tick,int load) const {
    const double dt=cycle/(ticks*factor);
    y.w=load?voltage(tick*(cycle/ticks)):0;
    const double rate=load?ticks/(cycle*load):0;
    const auto rhs=[&](double,State state){
      const double c=1/(1-state.u),field=c*state.w;
      const double dw=-state.w*(rate+c*c*state.v)/(c+.25);
      return State{state.v,field_factor*field*field-state.u-drag*state.v,dw};
    };
    for(int j=0;j<(horizon-tick)*factor;j++){
      // A passive network has no external energy supply. Even if all
      // remaining energy went into the spring, the limit must be reachable.
      if(j%8==0){
        const double stored=field_factor*y.w*y.w*(1/(1-y.u)+.25);
        const double total=.5*(y.u*y.u+y.v*y.v)+stored;
        if(total<.5*limit*limit-1e-7)return false;
        if(!std::isfinite(total))throw std::runtime_error("nonfinite switched state");
      }
      const State z=advance(y,0,dt,rhs);
      if(reaches(y,z,0,dt,rhs))return true;
      y=z;
    }
    return false;
  }
  Row compute() const{
    Row row{};
    std::vector<State> path;
    path.reserve(horizon+1);
    const double dt=cycle/(ticks*factor);
    State y{0,0,1};
    const auto rhs=[&](double t,State a){return driven(t,a);};
    path.push_back(y);
    for(int j=0;j<horizon*factor;j++){
      const State z=advance(y,j*dt,dt,rhs);
      if(!std::isfinite(z.u+z.v+z.w))throw std::runtime_error("nonfinite driven state");
      if(reaches(y,z,j*dt,dt,rhs)){row[0]=1;break;}
      y=z;
      if((j+1)%factor==0)path.push_back(y);
    }
    const int thresholds[]={1504,1504,1536,1696};
    const int holds[]={1,4,4,1};
    const int delays[]={0,16,32,64};
    const int loads[]={0,4,16,64};
    std::vector<int> cached(path.size(),-1);
    const int count=int(path.size());
    for(int r=0;r<4;r++)for(int phase=0;phase<32;phase++){
      const uint32_t bit=uint32_t(1)<<phase;
      int consecutive=0,alarm=-1;
      for(int k=phase;k<count;k+=32){
        const int code=std::min(8191,int(std::floor(path[k].w*1024+.5)));
        consecutive=code>=thresholds[r]?consecutive+1:0;
        if(consecutive==holds[r]){alarm=k;break;}
      }
      if(alarm>=0)row[1+r]|=bit;
      for(int i=0;i<4;i++){
        const int slot=r*4+i;
        const int at=alarm+delays[i];
        int mask=row[0]?15:0;
        if(alarm>=0 && at<count){
          row[5+slot]|=bit;
          if(cached[at]==-1){
            int value=0;
            for(int k=0;k<4;k++)if(controlled(path[at],at,loads[k]))value|=1<<k;
            cached[at]=value;
          }
          mask=cached[at];
        }
        for(int k=0;k<4;k++)if(mask&(1<<k))row[21+4*slot+k]|=bit;
      }
    }
    return row;
  }
};
int parse(const char* s){
  std::string arg(s);
  int n=std::stoi(arg);
  if(std::to_string(n)!=arg)throw std::invalid_argument("expected decimal integer");
  return n;
}
}

int main(int argc,char** argv){
  try{
    if(argc!=4)throw std::invalid_argument("usage: population FIRST COUNT STEPS_PER_PERIOD");
    const int first=parse(argv[1]),count=parse(argv[2]),steps=parse(argv[3]);
    if(first<0 || first>=262144 || count<=0 || count>262144-first ||
        (steps!=1024 && steps!=2048 && steps!=4096))
      throw std::invalid_argument("invalid population range or resolution");
#ifdef _WIN32
    _setmode(_fileno(stdout),_O_BINARY);
#endif
    const uint32_t one=1;
    if(*reinterpret_cast<const unsigned char*>(&one)!=1)throw std::runtime_error("requires little endian");
    for(int id=first;id<first+count;id++){
      Device d{(85+id%32)/100.,2*((id/32)%256)/1000.,(id/8192)*cycle/4,steps/ticks};
      const Row row=d.compute();
      if(std::fwrite(row.data(),sizeof(uint32_t),row.size(),stdout)!=row.size())
        throw std::runtime_error("write failed");
    }
    return std::fflush(stdout)==0?0:1;
  }catch(const std::exception& e){
    std::cerr<<e.what()<<'\n';
    return 1;
  }
}

