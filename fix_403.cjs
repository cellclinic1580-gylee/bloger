const fs = require('fs');
let code = fs.readFileSync('server.ts', 'utf-8');

code = code.replace(`        } catch (e) {
            console.error('Error fetching blog list:', e.message);
            break;
        }`, `        } catch (e: any) {
            console.error('Error fetching blog list:', e.message);
            if (e.response?.status === 403) {
                return res.status(500).json({ error: 'Naver IP Block: 네이버 봇 보안(Akamai)에 의해 현재 클라우드 서버 IP 접근이 차단되었습니다 (403 Forbidden). 로컬 환경에서 실행하거나 프록시를 설정해야 합니다.' });
            }
            break;
        }`);

fs.writeFileSync('server.ts', code);
