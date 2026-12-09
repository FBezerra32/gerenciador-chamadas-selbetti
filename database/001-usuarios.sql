SET XACT_ABORT ON;
BEGIN TRANSACTION;

IF SCHEMA_ID(N'portal') IS NULL
    EXEC(N'CREATE SCHEMA [portal] AUTHORIZATION [dbo];');

IF OBJECT_ID(N'portal.Usuarios', N'U') IS NULL
BEGIN
    CREATE TABLE [portal].[Usuarios] (
        [Id] int IDENTITY(1,1) NOT NULL CONSTRAINT [PK_PortalUsuarios] PRIMARY KEY,
        [Login] nvarchar(80) COLLATE Latin1_General_100_CI_AS NOT NULL,
        [Perfil] varchar(16) NOT NULL,
        [Sal] binary(16) NOT NULL,
        [SenhaHash] binary(32) NOT NULL,
        [CriadoEmUtc] datetime2(0) NOT NULL CONSTRAINT [DF_PortalUsuarios_CriadoEm] DEFAULT SYSUTCDATETIME(),
        CONSTRAINT [UQ_PortalUsuarios_Login] UNIQUE ([Login]),
        CONSTRAINT [CK_PortalUsuarios_Perfil] CHECK ([Perfil] IN ('administrador','operador'))
    );
END;

COMMIT TRANSACTION;
