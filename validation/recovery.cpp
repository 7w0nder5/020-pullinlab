// Independent voltage-state reference. Uses only a total-energy early exit.
// The pre-cut drive and post-cut circuit both integrate the terminal voltage.
#include <algorithm>
#include <array>
#include <cmath>
#include <cstdint>
#include <fstream>
#include <iostream>
#include <stdexcept>
#include <vector>

namespace {
constexpr int columns=512, horizon=12*columns;
constexpr double step=6.283185307179586476925286766559/columns;
constexpr double stop=.8;
constexpr double scale=4./27.;
struct Circuit {
    double bias,zeta,shunt;
    int rise,source,resolution;
};
struct State { double x,v,e,z; };
inline State plus(State a,State b,double dt){
    return {a.x+dt*b.x,a.v+dt*b.v,a.e+dt*b.e,a.z+dt*b.z};
}
template<bool drain> State slope(const Circuit &c,const State &y,double tick,double inv){
    const double gap=1-y.x,field=y.e/gap;
    const double drive=drain?0:(tick>=c.rise?c.bias:c.bias*tick/c.rise);
    const double speed=(inv*gap*(drive-y.e)-field*y.v)/(1+c.shunt*gap);
    return {y.v,scale*field*field-2*c.zeta*y.v-y.x,speed,drain?0:(.8/gap+.2-y.z)};
}
template<bool drain> State advance(const Circuit &c,const State &y,double tick,double dt,double inv){
    const double h=dt*step;
    const State a=slope<drain>(c,y,tick,inv);
    const State b=slope<drain>(c,plus(y,a,h/2),tick+dt/2,inv);
    const State f=slope<drain>(c,plus(y,b,h/2),tick+dt/2,inv);
    const State g=slope<drain>(c,plus(y,f,h),tick+dt,inv);
    State sum=plus(plus(plus(a,b,2),f,2),g,1);
    return plus(y,sum,h/6);
}
template<bool drain> bool crosses(const Circuit &c,State y,State next,double tick,double dt,double inv){
    if(next.x>=stop)return true;
    if(y.v<=0||next.v>0||std::max(y.x,next.x)<stop-.001)return false;
    double lo=0,hi=dt;
    for(int k=0;k<42;k++){
        const double mid=(lo+hi)/2;
        if(advance<drain>(c,y,tick,mid,inv).v>0)lo=mid;
        else hi=mid;
    }
    return advance<drain>(c,y,tick,hi,inv).x>=stop;
}
int divisions(const Circuit &c,int rc){
    return c.resolution/1024*std::max(2,64/rc);
}
bool after(const Circuit &c,State y,int tick,int drain){
    const int count=divisions(c,drain);
    const double dt=1./count,inv=1./(step*drain);
    for(int j=0;j<(horizon-tick)*count;j++){
        const double energy=y.x*y.x+y.v*y.v+2*scale*y.e*y.e*(1/(1-y.x)+c.shunt);
        if(!std::isfinite(energy))throw std::runtime_error("nonfinite discharge");
        if(energy<stop*stop-1e-9)return false;
        const State next=advance<true>(c,y,0,dt,inv);
        if(crosses<true>(c,y,next,0,dt,inv))return true;
        y=next;
    }
    return false;
}
void word(std::ostream &out,int x){
    if(x<0||x>65535)throw std::runtime_error("invalid word");
    out.put(static_cast<char>(x&255));out.put(static_cast<char>(x>>8));
}
void simulate(const Circuit &c,std::ostream &out,std::ostream &actions){
    std::vector<State> path;
    std::vector<int> codes;
    const int count=divisions(c,c.source);
    const double dt=1./count,inv=1./(step*c.source);
    State y={0,0,0,1};
    bool hit=false;
    for(int i=0;i<=horizon&&!hit;i++){
        if(!std::isfinite(y.x+y.e+y.v+y.z))throw std::runtime_error("nonfinite drive");
        path.push_back(y);
        codes.push_back(std::clamp(static_cast<int>(std::floor(y.z*1024+.5)),0,8191));
        if(i==horizon)break;
        for(int j=0;j<count;j++){
            const double tick=i+j*dt;
            const State next=advance<false>(c,y,tick,dt,inv);
            if(crosses<false>(c,y,next,tick,dt,inv)){hit=true;break;}
            y=next;
        }
    }
    const int length=static_cast<int>(path.size());
    out.put(hit?1:0);word(out,length);
    for(int x:codes)word(out,x);
    const int thresholds[]={1504,1504,1536,1696},holds[]={1,4,4,1};
    std::array<int,128> alarms;
    for(int r=0;r<4;r++)for(int phase=0;phase<32;phase++){
        int when=65535;
        for(int i=phase+32*(holds[r]-1);i<length;i+=32){
            bool pass=true;
            for(int k=0;k<holds[r];k++)if(codes[i-32*k]<thresholds[r])pass=false;
            if(pass){when=i;break;}
        }
        alarms[32*r+phase]=when;
        word(out,when);
    }
    for(int drain=4;drain<=512;drain*=2){
        std::vector<unsigned char> stops(length);
        for(int i=0;i<length;i++){
            stops[i]=after(c,path[i],i,drain);
            out.put(stops[i]);
        }
        std::array<unsigned char,512> block;
        for(int trip:alarms){
            for(int delay=0;delay<512;delay++){
                const int j=trip+delay;
                block[delay]=trip==65535?4:j>=length?(hit?2:3):stops[j];
            }
            actions.write(reinterpret_cast<const char*>(block.data()),block.size());
        }
    }
}
}
int main(int argc,char **argv){
    if(argc!=4)return 2;
    const int resolution=std::stoi(argv[1]);
    if(resolution!=2048&&resolution!=4096)return 2;
    std::ofstream records(argv[2],std::ios::binary),actions(argv[3],std::ios::binary);
    if(!records||!actions)return 3;
    int voltage,damping,rise,shunt,source;
    while(std::cin>>voltage>>damping>>rise>>shunt>>source){
        simulate({voltage/100.,damping/1000.,shunt/100.,rise,source,resolution},records,actions);
    }
    records.flush();actions.flush();
    return records&&actions&&std::cin.eof()?0:4;
}
