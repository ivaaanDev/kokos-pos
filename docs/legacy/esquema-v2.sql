


SET statement_timeout = 0;
SET lock_timeout = 0;
SET idle_in_transaction_session_timeout = 0;
SET client_encoding = 'UTF8';
SET standard_conforming_strings = on;
SELECT pg_catalog.set_config('search_path', '', false);
SET check_function_bodies = false;
SET xmloption = content;
SET client_min_messages = warning;
SET row_security = off;


COMMENT ON SCHEMA "public" IS 'standard public schema';



CREATE EXTENSION IF NOT EXISTS "pg_stat_statements" WITH SCHEMA "extensions";






CREATE EXTENSION IF NOT EXISTS "pgcrypto" WITH SCHEMA "extensions";






CREATE EXTENSION IF NOT EXISTS "supabase_vault" WITH SCHEMA "vault";






CREATE EXTENSION IF NOT EXISTS "uuid-ossp" WITH SCHEMA "extensions";





SET default_tablespace = '';

SET default_table_access_method = "heap";


CREATE TABLE IF NOT EXISTS "public"."categorias" (
    "id" integer NOT NULL,
    "nombre" character varying(50) NOT NULL,
    "activo" boolean DEFAULT true,
    "emoji" character varying(10) DEFAULT '🍽️'::character varying,
    "imagen_url" "text"
);


ALTER TABLE "public"."categorias" OWNER TO "postgres";


CREATE SEQUENCE IF NOT EXISTS "public"."categorias_id_seq"
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


ALTER SEQUENCE "public"."categorias_id_seq" OWNER TO "postgres";


ALTER SEQUENCE "public"."categorias_id_seq" OWNED BY "public"."categorias"."id";



CREATE TABLE IF NOT EXISTS "public"."configuracion" (
    "clave" character varying(100) NOT NULL,
    "valor" "text" NOT NULL,
    "actualizado_en" timestamp without time zone DEFAULT "now"()
);


ALTER TABLE "public"."configuracion" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."gastos" (
    "id" integer NOT NULL,
    "descripcion" character varying(255) NOT NULL,
    "monto" numeric(10,2) NOT NULL,
    "creado_en" timestamp without time zone DEFAULT CURRENT_TIMESTAMP,
    "activo" boolean DEFAULT true
);


ALTER TABLE "public"."gastos" OWNER TO "postgres";


CREATE SEQUENCE IF NOT EXISTS "public"."gastos_id_seq"
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


ALTER SEQUENCE "public"."gastos_id_seq" OWNER TO "postgres";


ALTER SEQUENCE "public"."gastos_id_seq" OWNED BY "public"."gastos"."id";



CREATE TABLE IF NOT EXISTS "public"."modificadores" (
    "id" integer NOT NULL,
    "categoria_destino" character varying(50) NOT NULL,
    "grupo" character varying(50) NOT NULL,
    "nombre" character varying(100) NOT NULL,
    "precio_extra" numeric(10,2) DEFAULT 0.00,
    "activo" boolean DEFAULT true
);


ALTER TABLE "public"."modificadores" OWNER TO "postgres";


CREATE SEQUENCE IF NOT EXISTS "public"."modificadores_id_seq"
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


ALTER SEQUENCE "public"."modificadores_id_seq" OWNER TO "postgres";


ALTER SEQUENCE "public"."modificadores_id_seq" OWNED BY "public"."modificadores"."id";



CREATE TABLE IF NOT EXISTS "public"."productos" (
    "id" integer NOT NULL,
    "nombre" character varying(100) NOT NULL,
    "precio_base" numeric(10,2) NOT NULL,
    "categoria" character varying(50) DEFAULT 'Pizzas'::character varying,
    "cobra_envio" boolean DEFAULT true,
    "activo" boolean DEFAULT true,
    "limite_gratis" integer DEFAULT 0,
    "precio_extra" numeric(10,2) DEFAULT 0.00
);


ALTER TABLE "public"."productos" OWNER TO "postgres";


CREATE SEQUENCE IF NOT EXISTS "public"."productos_id_seq"
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


ALTER SEQUENCE "public"."productos_id_seq" OWNER TO "postgres";


ALTER SEQUENCE "public"."productos_id_seq" OWNED BY "public"."productos"."id";



CREATE TABLE IF NOT EXISTS "public"."ticket_detalles" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "ticket_id" character varying(50),
    "producto_id" integer,
    "nombre_producto" character varying(100) NOT NULL,
    "cantidad" integer NOT NULL,
    "precio_unitario" numeric(10,2) NOT NULL,
    "notas" "text",
    "modificadores_ids" "jsonb" DEFAULT '[]'::"jsonb"
);


ALTER TABLE "public"."ticket_detalles" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."tickets" (
    "id" character varying(50) NOT NULL,
    "cliente" character varying(100),
    "id_zona" integer,
    "total" numeric(10,2) NOT NULL,
    "estado" character varying(20) DEFAULT 'COBRADO'::character varying,
    "creado_en" timestamp without time zone DEFAULT CURRENT_TIMESTAMP,
    "metodo_pago" character varying(50) DEFAULT 'EFECTIVO'::character varying,
    "nota_general" "text"
);


ALTER TABLE "public"."tickets" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."zonas" (
    "id" integer NOT NULL,
    "nombre" character varying(100) NOT NULL,
    "costo" numeric(10,2) NOT NULL,
    "tipo_cobro" character varying(20) DEFAULT 'VIAJE'::character varying,
    "activo" boolean DEFAULT true,
    "requiere_notas" boolean DEFAULT false
);


ALTER TABLE "public"."zonas" OWNER TO "postgres";


CREATE SEQUENCE IF NOT EXISTS "public"."zonas_id_seq"
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


ALTER SEQUENCE "public"."zonas_id_seq" OWNER TO "postgres";


ALTER SEQUENCE "public"."zonas_id_seq" OWNED BY "public"."zonas"."id";



ALTER TABLE ONLY "public"."categorias" ALTER COLUMN "id" SET DEFAULT "nextval"('"public"."categorias_id_seq"'::"regclass");



ALTER TABLE ONLY "public"."gastos" ALTER COLUMN "id" SET DEFAULT "nextval"('"public"."gastos_id_seq"'::"regclass");



ALTER TABLE ONLY "public"."modificadores" ALTER COLUMN "id" SET DEFAULT "nextval"('"public"."modificadores_id_seq"'::"regclass");



ALTER TABLE ONLY "public"."productos" ALTER COLUMN "id" SET DEFAULT "nextval"('"public"."productos_id_seq"'::"regclass");



ALTER TABLE ONLY "public"."zonas" ALTER COLUMN "id" SET DEFAULT "nextval"('"public"."zonas_id_seq"'::"regclass");



ALTER TABLE ONLY "public"."categorias"
    ADD CONSTRAINT "categorias_nombre_key" UNIQUE ("nombre");



ALTER TABLE ONLY "public"."categorias"
    ADD CONSTRAINT "categorias_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."configuracion"
    ADD CONSTRAINT "configuracion_pkey" PRIMARY KEY ("clave");



ALTER TABLE ONLY "public"."gastos"
    ADD CONSTRAINT "gastos_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."modificadores"
    ADD CONSTRAINT "modificadores_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."productos"
    ADD CONSTRAINT "productos_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."ticket_detalles"
    ADD CONSTRAINT "ticket_detalles_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."tickets"
    ADD CONSTRAINT "tickets_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."zonas"
    ADD CONSTRAINT "zonas_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."ticket_detalles"
    ADD CONSTRAINT "ticket_detalles_producto_id_fkey" FOREIGN KEY ("producto_id") REFERENCES "public"."productos"("id");



ALTER TABLE ONLY "public"."ticket_detalles"
    ADD CONSTRAINT "ticket_detalles_ticket_id_fkey" FOREIGN KEY ("ticket_id") REFERENCES "public"."tickets"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."tickets"
    ADD CONSTRAINT "tickets_id_zona_fkey" FOREIGN KEY ("id_zona") REFERENCES "public"."zonas"("id");





ALTER PUBLICATION "supabase_realtime" OWNER TO "postgres";


GRANT USAGE ON SCHEMA "public" TO "postgres";
GRANT USAGE ON SCHEMA "public" TO "anon";
GRANT USAGE ON SCHEMA "public" TO "authenticated";
GRANT USAGE ON SCHEMA "public" TO "service_role";





































































































































































GRANT ALL ON TABLE "public"."categorias" TO "anon";
GRANT ALL ON TABLE "public"."categorias" TO "authenticated";
GRANT ALL ON TABLE "public"."categorias" TO "service_role";



GRANT ALL ON SEQUENCE "public"."categorias_id_seq" TO "anon";
GRANT ALL ON SEQUENCE "public"."categorias_id_seq" TO "authenticated";
GRANT ALL ON SEQUENCE "public"."categorias_id_seq" TO "service_role";



GRANT ALL ON TABLE "public"."configuracion" TO "anon";
GRANT ALL ON TABLE "public"."configuracion" TO "authenticated";
GRANT ALL ON TABLE "public"."configuracion" TO "service_role";



GRANT ALL ON TABLE "public"."gastos" TO "anon";
GRANT ALL ON TABLE "public"."gastos" TO "authenticated";
GRANT ALL ON TABLE "public"."gastos" TO "service_role";



GRANT ALL ON SEQUENCE "public"."gastos_id_seq" TO "anon";
GRANT ALL ON SEQUENCE "public"."gastos_id_seq" TO "authenticated";
GRANT ALL ON SEQUENCE "public"."gastos_id_seq" TO "service_role";



GRANT ALL ON TABLE "public"."modificadores" TO "anon";
GRANT ALL ON TABLE "public"."modificadores" TO "authenticated";
GRANT ALL ON TABLE "public"."modificadores" TO "service_role";



GRANT ALL ON SEQUENCE "public"."modificadores_id_seq" TO "anon";
GRANT ALL ON SEQUENCE "public"."modificadores_id_seq" TO "authenticated";
GRANT ALL ON SEQUENCE "public"."modificadores_id_seq" TO "service_role";



GRANT ALL ON TABLE "public"."productos" TO "anon";
GRANT ALL ON TABLE "public"."productos" TO "authenticated";
GRANT ALL ON TABLE "public"."productos" TO "service_role";



GRANT ALL ON SEQUENCE "public"."productos_id_seq" TO "anon";
GRANT ALL ON SEQUENCE "public"."productos_id_seq" TO "authenticated";
GRANT ALL ON SEQUENCE "public"."productos_id_seq" TO "service_role";



GRANT ALL ON TABLE "public"."ticket_detalles" TO "anon";
GRANT ALL ON TABLE "public"."ticket_detalles" TO "authenticated";
GRANT ALL ON TABLE "public"."ticket_detalles" TO "service_role";



GRANT ALL ON TABLE "public"."tickets" TO "anon";
GRANT ALL ON TABLE "public"."tickets" TO "authenticated";
GRANT ALL ON TABLE "public"."tickets" TO "service_role";



GRANT ALL ON TABLE "public"."zonas" TO "anon";
GRANT ALL ON TABLE "public"."zonas" TO "authenticated";
GRANT ALL ON TABLE "public"."zonas" TO "service_role";



GRANT ALL ON SEQUENCE "public"."zonas_id_seq" TO "anon";
GRANT ALL ON SEQUENCE "public"."zonas_id_seq" TO "authenticated";
GRANT ALL ON SEQUENCE "public"."zonas_id_seq" TO "service_role";









ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT ALL ON SEQUENCES TO "postgres";
ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT ALL ON SEQUENCES TO "anon";
ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT ALL ON SEQUENCES TO "authenticated";
ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT ALL ON SEQUENCES TO "service_role";






ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT ALL ON FUNCTIONS TO "postgres";
ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT ALL ON FUNCTIONS TO "anon";
ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT ALL ON FUNCTIONS TO "authenticated";
ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT ALL ON FUNCTIONS TO "service_role";






ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT ALL ON TABLES TO "postgres";
ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT ALL ON TABLES TO "anon";
ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT ALL ON TABLES TO "authenticated";
ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT ALL ON TABLES TO "service_role";































