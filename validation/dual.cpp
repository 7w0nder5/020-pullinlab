// Long-double voltage reference. Traverse all quantizer transitions and
// enumerate every allowed integer observation for every constant-code cell.
#include <algorithm>
#include <array>
#include <cmath>
#include <iomanip>
#include <iostream>
#include <stdexcept>
#include <vector>
using namespace std;
using Real=long double;

struct Edge {Real u; int step;};
struct Pulse {vector<Edge> edges; Real energy;};
struct Region {Real lo,hi; int first,second;};

Pulse build(int ticks,int rc,Real h,Real p){
    const Real t=Real(ticks)/rc;
    auto signal=[=](Real gap){
        Real time=t*gap/(1+p*gap);
        return (1-expl(-time))*(1+p*gap)/(1+(h+p)*gap);
    };
    auto derivative=[=](Real gap){
        Real e=expl(-t*gap/(1+p*gap));
        return t*e*(1+(h+p)*gap)/(1+p*gap)-h*(1-e);
    };
    Real l=.2L,r=1;
    for(int i=0;i<70;++i){
        Real mid=(l+r)/2;
        if(derivative(mid)>0)l=mid;else r=mid;
    }
    Real peak=(l+r)/2,scale=1024/signal(1);
    int highest=int(signal(peak)*scale+.5L),last=int(signal(.2L)*scale+.5L);
    auto cross=[&](Real from,int code){
        Real to=peak;
        for(int i=0;i<62;++i){
            Real mid=(from+to)/2;
            if(signal(mid)*scale<code+.5L)from=mid;else to=mid;
        }
        return 1-(from+to)/2;
    };
    Pulse result;
    result.energy=signal(.2L)*(h+p+5);
    for(int k=1024;k<highest;++k)result.edges.push_back({cross(1,k),1});
    for(int k=highest-1;k>=last;--k)result.edges.push_back({cross(.2L,k),-1});
    return result;
}
vector<Region> combine(const Pulse &a,const Pulse &b,bool repeat){
    int x=1024,y=1024;
    size_t i=0,j=0;
    vector<Region> out;
    Real u=0;
    while(u<.8L){
        Real f=i<a.edges.size()?a.edges[i].u:.8L;
        Real g=j<b.edges.size()?b.edges[j].u:.8L;
        Real next=min(f,g);
        if(next<=u)throw runtime_error("Invalid cut order");
        out.push_back({u,next,x,y});
        if(next==.8L)break;
        if(fabsl(f-g)<1e-14L&&!repeat)throw runtime_error("Inspect coincident boundaries");
        if(f==next)x+=a.edges[i++].step;
        if(g==next)y+=b.edges[j++].step;
        u=next;
    }
    return out;
}
struct Bucket {int key=-1,first=0;};
void analyze(const Pulse &a,const Pulse &b,int m,int n){
    const auto regions=combine(a,b,m==n);
    for(int e=0;e<=2;++e){
        const int k=n?e:0;
        // Size for the absolute maximum number of observation labels.
        size_t size=64;
        while(size<2*regions.size()*(2*e+1)*(2*k+1))size*=2;
        vector<Bucket> seen(size);
        int labels=0;
        long long observations=0;
        Real diameter=0;
        for(size_t i=0;i<regions.size();++i){
            const auto &cell=regions[i];
            for(int x=cell.first-e;x<=cell.first+e;++x)
              for(int y=cell.second-k;y<=cell.second+k;++y){
                ++observations;
                const int key=x*8192+y;
                size_t index=(x*11939u+y*8779u)&(size-1);
                while(seen[index].key!=-1&&seen[index].key!=key)index=(index+1)&(size-1);
                Bucket &bin=seen[index];
                if(bin.key==-1){
                    bin.key=key;
                    bin.first=int(i);
                    ++labels;
                }
                diameter=max(diameter,cell.hi-regions[bin.first].lo);
              }
        }
        cout<<m<<' '<<n<<' '<<e<<' '<<regions.size()<<' '<<observations<<' '<<labels<<' '
            <<diameter<<' '<<a.energy+b.energy<<'\n';
    }
}
int main(){
    cout<<setprecision(19);
    int rc,extra;
    Real h;
    while(cin>>rc>>h>>extra){
        array<Pulse,32> p{};
        for(int m=1;m<=31;++m){
            p[m]=build(m,rc,h,Real(extra)/100);
            analyze(p[m],p[0],m,0);
        }
        for(int m=1;m<=15;++m)
            for(int n=m;m+n<=30;++n)analyze(p[m],p[n],m,n);
        cout.flush();
    }
    return cin.eof()?0:1;
}
