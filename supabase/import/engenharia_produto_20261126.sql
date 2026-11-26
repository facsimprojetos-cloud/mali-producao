-- Engenharia de produto: importa da planilha APP MALI (26/11/2026) os produtos e códigos, matérias-primas e fichas
create temp table ip(legado text, codigo text, nome text, estampa text, est text) on commit drop;
insert into ip values
('e70186b4','PJ001','BABY DOLL ANITTA',null,'030'),
('9a786ff2','BL001','BLUSA BD. AMAMENTAÇÃO','NÃO',null),
('8b4693a0','BL002','BLUSA BLOGUEIRA','SIM',null),
('e70186ae','BL003','BLUSA DE TULE',null,'024'),
('7348265c','BL004','BLUSA ONDINHA','SIM',null),
('93cc48b9','BL005','BLUSA PIJAMA','NÃO',null),
('37ea3889','BL006','BLUSA PIJAMA AMAMENTAÇÃO','NÃO',null),
('25f65aac','BL007','BLUSA SUEDE','SIM',null),
('f15cc782','CL001','CALÇA JOGGER','SIM','002'),
('863e153d','CL002','CALÇA LEGGING','SIM','005'),
('300fb05d','CL003','CALÇA LEGGING BLACK OUT','SIM',null),
('77c62bad','CL004','CALÇA LEGGING BOLSO BLACKOUT',null,null),
('a15b72a5','CL005','CALÇA LEGGING DUO','SIM',null),
('e70186a3','CL006','CALÇA LEGGING SUBLIMADA',null,'008'),
('e70186a1','CL007','CALÇA LEGGING TIKTOK',null,'006'),
('e70186a2','CL008','CALÇA LEGGING WORK',null,'007'),
('fa07743a','CL009','CALÇA PIJAMA','NÃO',null),
('e62123c7','CL010','CALÇA PIJAMA AMAMENTAÇÃO','NÃO',null),
('e70186b3','OT001','CALCINHA INF',null,'029'),
('05f085b7','OT002','CALÇOLINHA','SIM',null),
('a9375bd4','OT003','CALEÇON','SIM',null),
('7af5d3b8','BL008','CAMISA TULE','SIM',null),
('79423dfd','BL009','CAMISETA FITURBAN',null,null),
('9794b0a0','CM001','CAMISOLA AMAMENTAÇÃO','NÃO','032'),
('e70186aa','CS002','CASACO BOLSO LATERAL',null,'019'),
('6fbc81fb','CS001','CASACO CANGURU','SIM','001'),
('e70186af','CJ001','CJ CASACO + JOGGER',null,'025'),
('e70186c9','CJ002','CONJ CAROL BLACKOUT',null,'052'),
('e70186d1','CJ003','CONJ VIRGINIA BLACKOUT',null,'060'),
('b462c680','CJ004','CONJUNTO CAROL',null,'012'),
('9bc77bfe','CJ005','CONJUNTO SUEDE','SIM',null),
('e70186a4','CJ006','CONJUNTO VIRGÍNIA',null,'011'),
('3320dc2a','BL010','CROPPED TULE','SIM',null),
('e70186a8','BL011','CROPPED TULE ANITA',null,'017'),
('64ad3b63','CU001','CUECA BOX FEMININA','SIM',null),
('e70186cc','CU002','CUECA BOX MASC POLI',null,'055'),
('d83593ae','CU003','CUECA BOX MASCULINA INFANTIL','SIM',null),
('e70186b2','CU004','CUECA BOXER INF',null,'028'),
('e70186ac','PJ002','DOLL AMAMENTAÇÃO',null,'022'),
('e70186ad','PJ003','DOLL JÚLIA',null,'023'),
('e70186d0',null,'KIT 10 CUECA BOX POLI',null,'059'),
('e70186c8',null,'KIT 10 TG CNLA ALTA',null,'051'),
('e70186c3',null,'KIT 10 TG CNLA CONFORTO',null,'046'),
('e70186bc',null,'KIT 10 TG CNLA FIO',null,'039'),
('e70186c4',null,'KIT 12 TG CNLA CONFORTO',null,'047'),
('e70186bd',null,'KIT 12 TG CNLA FIO',null,'040'),
('e70186cd',null,'KIT 2 CUECA BOX POLI',null,'056'),
('e70186ce',null,'KIT 3 CUECA BOX POLI',null,'057'),
('e70186c6',null,'KIT 3 TG CNLA ALTA',null,'049'),
('e70186bf',null,'KIT 3 TG CNLA CONFORTO',null,'042'),
('e70186b8',null,'KIT 3 TG CNLA FIO',null,'035'),
('e70186c0',null,'KIT 4 TG CNLA CONFORTO',null,'043'),
('e70186b9',null,'KIT 4 TG CNLA FIO',null,'036'),
('e70186a7',null,'KIT 5 CUECA BOX FEMININA',null,'016'),
('e70186cf',null,'KIT 5 CUECA BOX POLI',null,'058'),
('e70186c7',null,'KIT 5 TG CNLA ALTA',null,'050'),
('e70186c1',null,'KIT 5 TG CNLA CONFORTO',null,'044'),
('e70186ba',null,'KIT 5 TG CNLA FIO',null,'037'),
('e70186c2',null,'KIT 6 TG CNLA CONFORTO',null,'045'),
('e70186bb',null,'KIT 6 TG CNLA FIO',null,'038'),
('e70186ca',null,'KIT2CNJ CAROL BLACKOUT',null,'053'),
('e70186cb',null,'KIT3CNJ CAROL BLACKOUT',null,'054'),
('97224210','CL011','LEGGING MICRO CANELADO',null,null),
('9228be3d','MC001','MACAQUINHO','SIM','020'),
('e70186b6','PJ004','PIJAMA',null,'033'),
('e70186b5','PJ005','PIJAMA AMAMENTAÇÃO',null,'031'),
('e70186d4','RG001','REGATA CROPED VISCO',null,'063'),
('e70186a9','RG002','REGATA ENJOY',null,'018'),
('4a3eaba1','SH001','SHORT BD. AMAMENTAÇÃO','SIM',null),
('2d5b9891','SH002','SHORT BLOGUEIRA','SIM',null),
('6de7fe9e','SH003','SHORT CAROL','SIM',null),
('f2ae9812','SH004','SHORT CRIS','SIM','003'),
('e70186a0','SH005','SHORT ESTAMPADO',null,'004'),
('8e9b147c','SH006','SHORT ONDINHA','SIM',null),
('e10d82aa','SH007','SHORT SUEDE','SIM',null),
('bf5c0eaf','SH008','SHORT VIRGINIA','SIM','010'),
('e70186d3','SH009','SHORT VIRGINIA BLACKOUT',null,'062'),
('e70186ab','ST001','SUTIÃ AMAMENTAÇÃO',null,'021'),
('e70186b0','ST002','SUTIÃ AMAMENTAÇÃO 02',null,'026'),
('e70186b1','ST003','SUTIÃ AMAMENTAÇÃO 03',null,'027'),
('e70186be','TG001','TANGA CANELA CONFORTO',null,'041'),
('e70186c5','TG002','TANGA CANELADA ALTA',null,'048'),
('e70186b7','TG003','TANGA CANELADA FIO',null,'034'),
('8e3471c7','TG004','TANGA COSTA DUPLA',null,null),
('9d1b7253','TG005','TANGA LASER','SIM','015'),
('8117cc39',null,'TESTE JU','SIM',null),
('68d8ecaf','OT004','TOMARA QUE CAIA','SIM',null),
('d10074b4','TP002','TOP APROVEITAMENTO','SIM',null),
('246655f6','TP003','TOP APROVEITAMENTO MICRO CANELADO',null,null),
('0b482526','TP004','TOP CAROL','SIM',null),
('e70186a6','TP005','TOP DOLL BLOGUEIRA',null,'014'),
('e70186a5','TP006','TOP DOLL VIRGINIA',null,'013'),
('23b1bf79','TP007','TOP DOOL RENDA VIRGINIA','SIM',null),
('5233e60c','TP008','TOP MICRO CANELADO',null,null),
('42f88c3d',null,'TOP TESTE','SIM',null),
('A1','TP001','TOP VIRGÍNIA','SIM','009'),
('e70186d2','TP009','TOP VIRGINIA BLACKOUT',null,'061');
-- produtos existentes: códigos (sem sobrescrever o que já tem)
update mali.produtos p set codigo = coalesce(nullif(p.codigo,''), ip.codigo), codigo_estoque = coalesce(nullif(p.codigo_estoque,''), ip.est)
from ip where p.legado_id = ip.legado or (p.legado_id is null and upper(p.nome) = upper(ip.nome));
-- produtos novos (os que ainda não existiam no sistema)
insert into mali.produtos(codigo, codigo_estoque, nome, estamparia_apos, legado_id)
select ip.codigo, ip.est, ip.nome, coalesce(ip.estampa = 'SIM', false), ip.legado from ip
where not exists (select 1 from mali.produtos p where p.legado_id = ip.legado or upper(p.nome) = upper(ip.nome));

-- fornecedor citado na matéria-prima
insert into mali.fornecedores(nome) values ('Fornecedor 1') on conflict do nothing;

-- matérias-primas novas / dados técnicos
update mali.materias_primas set rendimento = 1.5, largura = 1.88, gramatura = 250, fornecedor_id = (select id from mali.fornecedores where upper(nome) = 'FORNECEDOR 1'), fornecedor = 'Fornecedor 1'
 where legado_id = 'd9a23641';
update mali.materias_primas set tipo = 'ACESSÓRIO' where legado_id = 'a3be069a';
insert into mali.materias_primas(nome, unidade, tipo, valor, rendimento, largura, gramatura, legado_id)
select v.* from (values
 ('BLACKOUT','KG','TECIDO',39.90::numeric,1.9::numeric,1.65::numeric,300::numeric,'50c854a2'),
 ('ELÁSTICO /20','METRO','AVIAMENTO',0.17,1,null,null,'3046ac4d'),
 ('ELÁSTICO /7','METRO','AVIAMENTO',0.09,1,null,null,'d91dd213'),
 ('FORRO FEEL FIGHTER','KG','TECIDO',53.90,4.9,1.7,120,'c469985b'),
 ('TRANSFER','UNIDADE','ESTAMPA',0.60,1,null,null,'d834ed54')) v(nome,unidade,tipo,valor,rend,larg,gram,leg)
where not exists (select 1 from mali.materias_primas m where m.legado_id = v.leg);

-- ficha de materiais (consumo por peça)
insert into mali.ficha_tecnica(produto_id, materia_prima_id, consumo)
select p.id, m.id, v.consumo from (values
 ('bf5c0eaf','30a1953d',0.3::numeric),('bf5c0eaf','ff8aad6d',1.2),('bf5c0eaf','a3be069a',2),
 ('6fbc81fb','d9a23641',0.8),('6fbc81fb','a3be069a',2),
 ('4a3eaba1','30a1953d',0.3),('4a3eaba1','d8ac7344',1.5),('4a3eaba1','d8ac7345',1),
 ('A1','50c854a2',0.09),('A1','3046ac4d',0.8),('A1','d91dd213',0.2),('A1','c469985b',0.01),('A1','d834ed54',1)) v(prod, mp, consumo)
join mali.produtos p on p.legado_id = v.prod join mali.materias_primas m on m.legado_id = v.mp
on conflict (produto_id, materia_prima_id) do update set consumo = excluded.consumo;

-- ficha do produto
insert into mali.fichas_produto(produto_id, referencia, criacao, pilotagem, grade, info_corte)
select p.id, v.ref, v.cri, v.pil, v.gr, v.corte from (values
 ('42f88c3d','041','RAMON FREITAS','CRISTIANE CASTRO','P , M , G , GG','NÃO ENFESTAR ESPELHADO / COSTAS PARA ESTAMPARIA (MALI) / FRENTE PARA ESTAMPARIA  (SACOLEIRO)'),
 ('6fbc81fb','BL22','RAMON','RAMON','M , G , GG','DEIXAR LINHAS DA OVERLOQUE'),
 ('23b1bf79','TPD',null,null,'P , M , G',null)) v(prod, ref, cri, pil, gr, corte)
join mali.produtos p on p.legado_id = v.prod
on conflict (produto_id) do update set referencia = coalesce(mali.fichas_produto.referencia, excluded.referencia), criacao = coalesce(mali.fichas_produto.criacao, excluded.criacao),
  pilotagem = coalesce(mali.fichas_produto.pilotagem, excluded.pilotagem), grade = coalesce(mali.fichas_produto.grade, excluded.grade), info_corte = coalesce(mali.fichas_produto.info_corte, excluded.info_corte);

-- ficha de medidas (cm)
insert into mali.ficha_medidas(produto_id, descricao, medidas, ordem)
select p.id, v.d, jsonb_build_object('P', v.p, 'M', v.m, 'G', v.g, 'GG', v.gg), v.o from (values
 ('42f88c3d','CAVA DOBRADA','22','23','24','25',1),('42f88c3d','FRENTE + COSTAS DOBRADO','34','35','36','37',2),('42f88c3d','BASE','32','34','36','38',3),
 ('42f88c3d','ALÇAS','27','27','29','31',4),('42f88c3d','DISTANCIA ALÇAS DA LATERAL PARA DENTRO','F: 7 e 8 / C: 11 e 12','F: 9 e 10 / C: 13 e 14','F: 11 e 12 / C: 15 e 16','F: 13 e 14 / C: 17 e 18',5),
 ('6fbc81fb','CAVA','24','25','26','27',1)) v(prod, d, p, m, g, gg, o)
join mali.produtos p on p.legado_id = v.prod
where not exists (select 1 from mali.ficha_medidas fm where fm.produto_id = p.id and upper(fm.descricao) = upper(v.d));

-- ficha de processos: sequência da planilha, mantendo o tempo já cadastrado da mesma operação
create temp table fp(prod text, seq int, nome text) on commit drop;
insert into fp values
('42f88c3d',1,'PREGAR FORRO FRENTE'),
('42f88c3d',2,'FECHAR LATERAL DIREITA'),
('42f88c3d',3,'PASSAR ELÁSTICO BASE'),
('42f88c3d',4,'FECHAR LATERAL ESQUERDA COM ETIQUETA'),
('42f88c3d',5,'REBATER BASE'),
('42f88c3d',6,'PREGAR VIÉS EM TODA A PEÇA + ALÇAS'),
('42f88c3d',7,'MARCAR ALÇAS'),
('42f88c3d',8,'ARREMATAR LATERAIS E ALÇAS 6X'),
('42f88c3d',9,'LIMPAR E REVISAR'),
('42f88c3d',10,'EMBALAR'),
('A1',1,'PASSAR ELÁSTICO NO MEIO'),
('A1',2,'PREGAR FORRO'),
('A1',3,'FECHAR LATERAL ESQUERDA COM ETIQUETA'),
('A1',4,'PASSAR ELÁSTICO NA BASE'),
('A1',5,'FECHAR LATERAL DIREITA'),
('A1',6,'REBATER ELÁSTICO BASE'),
('A1',7,'PREGAR VIÉS DECOTE + COSTAS + CAVAS + ALÇAS'),
('A1',8,'MEDIR E MARCAR AS ALÇAS'),
('A1',9,'ARREMATAR ALÇAS 2X'),
('A1',10,'REVISAR E LIMPAR'),
('A1',11,'EMBALAR'),
('A1',12,'TAG'),
('f15cc782',1,'MONTAR CÓS'),
('f15cc782',2,'GAVIÃO FRENTE'),
('f15cc782',3,'GAVIÃO COSTA'),
('f15cc782',4,'MONTAR PÉZINHO'),
('f15cc782',5,'FECHAR BOLSO'),
('f15cc782',6,'PREGAR E CHULEAR BOLSO'),
('f15cc782',7,'FECHAR LATERAL E ENTRE PERNAS'),
('f15cc782',8,'PREGAR CÓS'),
('f15cc782',9,'PREGAR PÉZINHO'),
('f15cc782',10,'FAZER VIÉS'),
('f15cc782',11,'TRAVETAR VIÉS'),
('f15cc782',12,'TAG'),
('6fbc81fb',1,'FECHAR OMBROS OVL'),
('6fbc81fb',2,'FECHAR CAPUZ'),
('6fbc81fb',3,'BAINHA BOLSO'),
('6fbc81fb',4,'BAINHA CAPUZ'),
('6fbc81fb',5,'PREGAR BOLSO RETA'),
('6fbc81fb',6,'UNIR OMBRO'),
('6fbc81fb',7,'PREGAR CAPUZ'),
('6fbc81fb',8,'PREGAR MANGAS'),
('6fbc81fb',9,'FECHAR LATERAIS'),
('6fbc81fb',10,'FECHAR PUNHO'),
('6fbc81fb',11,'FECHAR CÓIS'),
('6fbc81fb',12,'PREGAR PUNHO'),
('6fbc81fb',13,'PREGAR CÓS'),
('6fbc81fb',14,'REVISAR'),
('6fbc81fb',15,'EMBALAR');
insert into mali.processos(nome) select distinct upper(nome) from fp on conflict (nome) do update set ativo = true;
create temp table tempos on commit drop as
select pp.produto_id, pr.nome, pp.tempo_seg from mali.produto_processos pp join mali.processos pr on pr.id = pp.processo_id;
delete from mali.produto_processos where produto_id in (select p.id from mali.produtos p where p.legado_id in (select distinct prod from fp));
insert into mali.produto_processos(produto_id, processo_id, sequencia, tempo_seg)
select p.id, pr.id, fp.seq, coalesce((select t.tempo_seg from tempos t where t.produto_id = p.id and t.nome = upper(fp.nome) limit 1), 0)
from fp join mali.produtos p on p.legado_id = fp.prod join mali.processos pr on pr.nome = upper(fp.nome);
