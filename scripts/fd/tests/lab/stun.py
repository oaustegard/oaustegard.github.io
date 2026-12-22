# A minimal STUN server: tells every caller the address its packet came from. Usage: stun.py ADDRESS
import socket,struct,sys
s=socket.socket(socket.AF_INET,socket.SOCK_DGRAM); s.bind((sys.argv[1],19302))
while True:
    d,(h,p)=s.recvfrom(2048)
    if len(d)<20 or d[:2]!=b'\0\1': continue
    x=struct.pack('!BBH',0,1,p^0x2112)+bytes(a^b for a,b in zip(socket.inet_aton(h),b'\x21\x12\xa4\x42'))
    a=struct.pack('!HH',0x20,8)+x
    s.sendto(struct.pack('!HH',0x101,len(a))+d[4:20]+a,(h,p))
