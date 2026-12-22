#!/bin/bash
# lab.sh up|down N : two hosts (fdaN, fdbN) behind separate port-preserving, address+port-filtering NATs, plus a STUN server
N=$2; W=100.64.$N; OUT=${LAB_OUT:-/tmp/fd-lab}; mkdir -p "$OUT"
case $1 in
up)
  for n in a b na nb i; do ip netns add fd$n$N; ip -n fd$n$N link set lo up; done
  ip -n fdi$N link add br0 type bridge; ip -n fdi$N addr add $W.10/24 dev br0; ip -n fdi$N link set br0 up
  k=1
  for s in a b; do
    ip link add l$s$N type veth peer name r$s$N; ip link set l$s$N netns fd$s$N; ip link set r$s$N netns fdn$s$N
    ip link add w$s$N type veth peer name x$s$N; ip link set w$s$N netns fdn$s$N; ip link set x$s$N netns fdi$N
    ip -n fd$s$N addr add 10.$k.0.2/24 dev l$s$N; ip -n fd$s$N link set l$s$N up
    ip -n fdn$s$N addr add 10.$k.0.1/24 dev r$s$N; ip -n fdn$s$N link set r$s$N up
    ip -n fd$s$N route add default via 10.$k.0.1
    ip -n fdn$s$N addr add $W.$k/24 dev w$s$N; ip -n fdn$s$N link set w$s$N up
    ip -n fdi$N link set x$s$N master br0; ip -n fdi$N link set x$s$N up
    ip netns exec fdn$s$N sysctl -qw net.ipv4.ip_forward=1
    ip netns exec fdn$s$N nft -f - <<R
table ip nat {
  chain post {
    type nat hook postrouting priority 100
    oifname "w$s$N" masquerade
  }
}
table ip filter {
  chain f1 {
    type filter hook forward priority 0; policy drop
    ct state established,related accept
    iifname "r$s$N" accept
  }
  chain i1 {
    type filter hook input priority 0; policy accept
    iifname "w$s$N" ct state new drop
  }
}
R
    k=$((k+1))
  done
  for s in a b; do printf '#!/bin/bash\nexec ip netns exec fd%s%s /opt/pw-browsers/chromium "$@"\n' $s $N > "$OUT/chr-$s$N"; chmod +x "$OUT/chr-$s$N"; done
  ;;
down) for n in a b na nb i; do ip netns del fd$n$N 2>/dev/null; done;;
esac
