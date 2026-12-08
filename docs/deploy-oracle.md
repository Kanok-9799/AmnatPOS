# ติดตั้ง AmnatPOS บน Oracle Cloud (ฟรีตลอด)

ใช้เครื่อง Always Free ของ Oracle: ไม่มีค่าใช้จ่ายรายเดือน ต้องใช้บัตรเครดิตยืนยันตัวตนตอนสมัคร (Oracle จะกันเงินประมาณ 1 ดอลลาร์ แล้วคืนให้)

เวลาที่ใช้ประมาณ 1 ชั่วโมง ทำครั้งเดียว

## 1. สมัคร Oracle Cloud

1. เข้า https://www.oracle.com/cloud/free/ กด **Start for free**
2. กรอกอีเมล ชื่อ และประเทศ Thailand
3. **Home Region เลือก Singapore** (เปลี่ยนทีหลังไม่ได้ และอยู่ใกล้ไทยที่สุด)
4. ยืนยันบัตรเครดิต แล้วรอให้บัญชีพร้อม (ปกติไม่กี่นาที บางครั้งเป็นชั่วโมง)

## 2. สร้างเครื่องเซิร์ฟเวอร์ (VM)

1. เมนู **Compute > Instances > Create instance**
2. Name: `amnatpos`
3. **Image**: กด Change image เลือก **Canonical Ubuntu 24.04**
4. **Shape**: กด Change shape > **Ampere** > `VM.Standard.A1.Flex` ตั้ง **2 OCPU, 12 GB** (ยังอยู่ในโควตาฟรี)
   - ถ้าขึ้นว่า *Out of capacity* ให้ลองใหม่อีกครั้งภายหลัง หรือใช้ `VM.Standard.E2.1.Micro` (เล็กกว่า แต่ใช้กับร้านได้)
5. **Networking**: ปล่อยค่าเดิม ให้มี *Assign a public IPv4 address*
6. **Add SSH keys**: เลือก *Generate a key pair for me* แล้วกด **Save private key** เก็บไฟล์ไว้ให้ดี (หายแล้วเข้าเครื่องไม่ได้)
7. กด **Create** รอจนสถานะเป็น Running แล้วจด **Public IP address**

## 3. เปิดพอร์ต 80 และ 443 ให้เข้าเว็บได้

1. ในหน้า instance กดที่ **Subnet** > **Security Lists** > **Default Security List**
2. **Add Ingress Rules** เพิ่ม 1 กฎ:
   - Source CIDR: `0.0.0.0/0`
   - IP Protocol: TCP
   - Destination Port Range: `80,443`
3. กด Add (ไฟร์วอลล์ในเครื่อง สคริปต์ติดตั้งจะเปิดให้เอง)

## 4. เข้าเครื่องและติดตั้ง

บน Windows เปิด PowerShell แล้วพิมพ์ (เปลี่ยนชื่อไฟล์กุญแจและ IP ให้ตรง)

```
ssh -i C:\path\ssh-key.key ubuntu@<Public IP>
```

ในเครื่องเซิร์ฟเวอร์

```
git clone https://github.com/Kanok-9799/AmnatPOS.git
cd AmnatPOS
sudo bash deploy/setup-server.sh
```

ถ้า repo เป็น private ให้สร้าง token ที่ GitHub (Settings > Developer settings > Fine-grained tokens, สิทธิ์ Contents: Read-only) แล้วใช้แทนรหัสผ่านตอน `git clone`

สคริปต์จะ

- ติดตั้ง PocketBase และตั้งให้เปิดเองทุกครั้งที่เครื่องรีสตาร์ต
- ทำเว็บแบบ https ให้อัตโนมัติ ที่อยู่เว็บคือ `https://<IP แบบขีด>.sslip.io` เช่น IP `140.1.2.3` จะเป็น `https://140-1-2-3.sslip.io`
- สำรองฐานข้อมูลทุกวันหลัง 20:00 น. ไว้ที่ `/opt/amnatpos/backups`

ถ้ามีโดเมนของตัวเอง ให้ชี้ DNS มาที่ IP นี้ก่อน แล้วรัน `sudo bash deploy/setup-server.sh pos.ชื่อร้าน.com`

## 5. ตั้งค่าครั้งแรก

1. สร้างบัญชีผู้ดูแลฐานข้อมูล (superuser) ใช้สำหรับย้ายข้อมูลและแก้ปัญหาเท่านั้น

   ```
   sudo -u amnatpos /opt/amnatpos/pocketbase superuser upsert อีเมล รหัสผ่าน --dir /opt/amnatpos/pb_data
   ```

2. เปิด `https://<ที่อยู่เว็บ>/` จะเจอหน้าตั้งค่าร้าน กรอกชื่อร้าน สาขาแรก และผู้ดูแลระบบคนแรก
3. เมนู **ข้อมูล > สาขา** เพิ่มสาขาที่ 2 ใส่ **สาขาตามสรรพากร** (เช่น `00001`) ที่อยู่ และโทร ของแต่ละสาขา (ใบกำกับภาษีของบิลจะพิมพ์ข้อมูลของสาขาที่ขาย)
4. เมนู **ข้อมูล > พนักงาน** เพิ่มพนักงานและเลือกสาขาให้แต่ละคน

## 6. ย้ายข้อมูลจาก SabuySoft

รันบนเครื่องที่มีฐานข้อมูล SabuySoft (ดูหัวข้อ *ย้ายข้อมูลจาก SabuySoft* ใน README) โดยชี้ไปที่เว็บใหม่

```
python tools/import_sabuysoft.py --mssql-password ... --pb-url https://<ที่อยู่เว็บ> --pb-email <superuser> --pb-password <รหัส>
```

ข้อมูลเก่าทั้งหมดจะเข้าสาขาแรก

## 7. เข้าสู่ระบบด้วย Google (ถ้าต้องการ)

1. https://console.cloud.google.com/ > APIs & Services > Credentials > **Create credentials > OAuth client ID** > Web application
2. **Authorized redirect URIs** ใส่ `https://<ที่อยู่เว็บ>/`
3. คัดลอก Client ID และ Client secret ไปใส่ในไฟล์ `/opt/amnatpos/amnatpos.env`

   ```
   sudo nano /opt/amnatpos/amnatpos.env
   sudo systemctl restart amnatpos
   ```

4. พนักงานต้องมีบัญชีในระบบที่ใช้อีเมล Google เดียวกันก่อน ถึงจะเข้าด้วย Google ได้

## 8. สำรองข้อมูลขึ้น Google Drive

เครื่องเซิร์ฟเวอร์ไม่มีหน้าจอ จึงต้องขอสิทธิ์ Drive ผ่านคอมพิวเตอร์ที่ร้าน

1. ที่คอม Windows ดาวน์โหลด rclone จาก https://rclone.org/downloads/ แตกไฟล์ แล้วรัน `rclone authorize "drive"` จะเปิดเบราว์เซอร์ให้เข้าบัญชี Google ของร้าน เสร็จแล้วคัดลอกข้อความ token ที่ขึ้นมา
2. ที่เซิร์ฟเวอร์รัน `sudo -u amnatpos rclone config` แล้วตอบ
   - `n` (new remote) ตั้งชื่อ `gdrive`
   - Storage เลือก `drive`, client id/secret เว้นว่าง, scope เลือก `1` (full access)
   - *Use web browser to automatically authenticate?* ตอบ `n` แล้ววาง token จากข้อ 1
3. ทุกคืนเวลา 04:45 น. ระบบจะคัดลอกไฟล์สำรองไปที่ Drive `AmnatPOS/02-โปรเจกต์-AmnatPOS/backups-cloud` และไฟล์รายปีไปที่ `archive`

## อัปเดตโปรแกรม

ทำที่หน้าเว็บได้เลย ไม่ต้องใช้ Terminal: เข้าระบบด้วยบัญชีผู้ดูแล (admin) แล้วไปที่เมนู **File > Update Program** กด "อัปเดตเป็นเวอร์ชันล่าสุด" ระบบจะสำรองฐานข้อมูลก่อน ดาวน์โหลดโปรแกรมใหม่จาก GitHub (สาขาตาม `AMNATPOS_UPDATE_REF` ใน `/opt/amnatpos/amnatpos.env`) แล้วเริ่มระบบใหม่เอง ฐานข้อมูลไม่ถูกลบ โปรแกรมชุดก่อนเก็บไว้ที่ `/opt/amnatpos/prev`

ถ้าหน้าเว็บอัปเดตไม่ได้ (เช่นเซิร์ฟเวอร์ที่ติดตั้งก่อนมีเมนูนี้ ต้องทำแบบนี้ครั้งเดียว):

```
cd ~/AmnatPOS && git pull && sudo bash deploy/setup-server.sh
```

## ข้อควรรู้

- **Oracle อาจเรียกคืนเครื่องฟรีที่ใช้งานน้อยมาก** (CPU ต่ำกว่า 20% ติดต่อกัน 7 วัน) ร้านที่ขายทุกวันมักไม่โดน แต่ไฟล์สำรองบน Drive ทุกคืนคือหลักประกัน ถ้าโดนเรียกคืนให้สร้างเครื่องใหม่ตามขั้นตอนนี้แล้วนำไฟล์สำรองล่าสุดมาวางเป็น `/opt/amnatpos/pb_data/data.db`
- ถ้าอยากตัดความเสี่ยงนี้ อัปเกรดบัญชีเป็น **Pay As You Go** ได้ ยังใช้เครื่องฟรีเหมือนเดิม และไม่เสียเงินถ้าไม่ใช้เกินโควตา
- ดูสถานะโปรแกรม: `sudo systemctl status amnatpos`, ดู log: `sudo journalctl -u amnatpos -n 100`
