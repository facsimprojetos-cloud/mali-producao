alter table mali.estoque_mov drop constraint if exists estoque_mov_origem_check;
alter table mali.estoque_mov add constraint estoque_mov_origem_check check (origem in ('PRODUÇÃO','EXPEDIÇÃO','ESTAMPARIA','AJUSTE','DEVOLUÇÃO','EMBALAGEM'));
