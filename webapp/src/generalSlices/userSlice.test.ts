import reducer, {
  addOrModifyOrgAssociationByOrgId,
  getFilteredOrganizationNameObjects,
  selectIsAdminOrAbove,
  selectIsOperatorOrAbove,
  selectIsSuperUser,
  selectIsUserOrAbove,
} from "./userSlice";
import {
  // async thunks
  keycloakLogin,

  // reducers
  logout,
  changeOrganization,
  changeOrganizationName,
  deleteOrgAssociationByOrgId,
  setLoading,
  setLoginFailure,

  // selectors
  selectAuthLoginData,
  selectToken,
  selectRole,
  selectOrganizationName,
  selectName,
  selectEmail,
  selectSuperUser,
  selectTokenExpiration,
  selectLoginFailure,
  selectLoading,
  selectLoadingGlobal,
  selectOrganizationId,
} from "./userSlice";
import AuthApi from "../apis/auth-api";
import {
  UserManager,
  LocalStorageManager,
  SecureStorageManager,
} from "../managers";
import { setupJestCanvasMock } from "jest-canvas-mock";

beforeEach(() => {
  jest.resetAllMocks();
  setupJestCanvasMock();
});
import { RootState } from "../store";

describe("user reducer", () => {
  it("should handle initial state", () => {
    expect(reducer(undefined, { type: "unknown" })).toEqual({
      loading: true,
      value: {
        authLoginData: null,
        organization: undefined,
        loginFailure: false,
        loginMessage: "",
        routeNotFound: false,
      },
    });
  });

  describe("organization name lookup", () => {
    it("prefers directory names for organizations missing or stale in the JWT and falls back to the ID", () => {
      expect(
        getFilteredOrganizationNameObjects(
          [7, 42],
          [{ organization: 7, name: "Old name", role: "ADMIN" }],
          [{ id: 7, name: "Current name" }],
        ),
      ).toEqual([
        { id: 7, name: "Current name" },
        { id: 42, name: 42 },
      ]);
    });

    it("keeps JWT organization names when no directory is provided", () => {
      expect(
        getFilteredOrganizationNameObjects(
          [7, 42],
          [{ organization: 7, name: "JWT name", role: "ADMIN" }],
        ),
      ).toEqual([
        { id: 7, name: "JWT name" },
        { id: 42, name: 42 },
      ]);
    });
  });
});

describe("async thunks", () => {
  const initialState: RootState["user"] = {
    loading: null,
    value: {
      authLoginData: null,
      organization: null,
      loginFailure: undefined,
      loginMessage: "",
      routeNotFound: false,
    },
  };

  beforeAll(() => {
    jest.mock("../apis/auth-api");
    jest.mock("../managers");
  });

  afterAll(() => {
    jest.unmock("../apis/auth-api");
    jest.unmock("../managers");
  });

  describe("login", () => {
    it("returns and calls the api correctly", async () => {
      const dispatch = jest.fn();
      const getState = jest.fn();
      const kcToken = "token";
      const action = keycloakLogin(kcToken);
      Date.now = jest.fn(() => new Date(Date.UTC(2022, 1, 1)).valueOf());
      const testData = { data: "testingData" };
      const userData = { ...testData, name: "undefined undefined" };
      const data = {
        data: userData,
        token: kcToken,
        expires_at: Date.now() + 590000,
      };
      AuthApi.logIn = jest.fn().mockReturnValue(data);
      try {
        const resp = await action(dispatch, getState, undefined);
        expect(resp.payload).toEqual({
          data: userData,
          token: kcToken,
          expires_at: Date.now() + 590000,
        });
        expect(AuthApi.logIn).toHaveBeenCalledWith("token");
      } catch (e) {
        (Date.now as any).mockClear();
        throw e;
      }
    });

    it("Updates the state correctly pending", async () => {
      const loading = true;
      const state = reducer(initialState, {
        type: "user/login/pending",
      });
      expect(state).toEqual({
        ...initialState,
        loading,
        value: {
          ...initialState.value,
        },
      });
    });

    it("Updates the state correctly fulfilled", async () => {
      const loading = false;
      const loginFailure = false;
      const organization = { name: "organizationName" };
      const authLoginData = { data: { organizations: [organization] } };
      LocalStorageManager.setAuthData = jest.fn();
      const state = reducer(initialState, {
        type: "user/login/fulfilled",
        payload: authLoginData,
      });

      expect(state).toEqual({
        ...initialState,
        loading,
        value: {
          ...initialState.value,
          loginFailure,
          organization,
          authLoginData,
        },
      });
      expect(LocalStorageManager.setAuthData).toHaveBeenCalledWith(
        authLoginData,
      );
    });

    it("preserves the selected organization by ID when refreshed login data includes it", () => {
      const selectedOrganization = {
        organization: 2,
        name: "Selected organization",
        role: "ADMIN",
      };
      const organizations = [
        { organization: 1, name: "First organization", role: "USER" },
        selectedOrganization,
      ];
      const previousState = {
        ...initialState,
        value: { ...initialState.value, organization: selectedOrganization },
      };
      const authLoginData = {
        token: "refreshed-token",
        data: { organizations },
      };
      LocalStorageManager.setAuthData = jest.fn();
      SecureStorageManager.setUserRole = jest.fn();

      const state = reducer(previousState as any, {
        type: "user/login/fulfilled",
        payload: authLoginData,
      });

      expect(state.value.organization).toEqual(selectedOrganization);
      expect(SecureStorageManager.setUserRole).toHaveBeenCalledWith(
        selectedOrganization,
      );
    });

    it.each([true, false])(
      "restores the selected organization on refresh when membership remains (%s)",
      (stillMember) => {
        const first = { organization: 1, name: "First", role: "USER" as const };
        const selected = {
          organization: 2,
          name: "Selected",
          role: "USER" as const,
        };
        const refreshed = {
          ...selected,
          name: "Renamed",
          role: "OPERATOR" as const,
        };
        const authLoginData = {
          data: { organizations: stillMember ? [first, refreshed] : [first] },
        };
        const persistRole = jest.spyOn(SecureStorageManager, "setUserRole");
        try {
          const state = reducer(
            {
              ...initialState,
              value: { ...initialState.value, organization: selected },
            },
            { type: "user/login/fulfilled", payload: authLoginData },
          );
          const expected = stillMember ? refreshed : first;
          expect(state.value.organization).toEqual(expected);
          expect(persistRole).toHaveBeenCalledWith(expected);
        } finally {
          persistRole.mockRestore();
        }
      },
    );

    it("Updates the state correctly rejected", async () => {
      const loading = false;
      const loginFailure = true;
      const loginMessage = "error message";
      LocalStorageManager.removeAuthData = jest.fn();
      const state = reducer(initialState, {
        type: "user/login/rejected",
        payload: loginMessage,
      });
      expect(state).toEqual({
        ...initialState,
        loading,
        value: { ...initialState.value, loginFailure, loginMessage },
      });
      expect(LocalStorageManager.removeAuthData).toHaveBeenCalled();
    });
  });
});

describe("reducers", () => {
  const initialState: RootState["user"] = {
    loading: null,
    value: {
      authLoginData: null,
      organization: null,
      loginFailure: null,
      loginMessage: "",
      routeNotFound: false,
    },
  };

  it("updates an organization association by ID even when its name differs", () => {
    const organization = {
      organization: 1,
      name: "Old name",
      role: "USER" as UserRole,
    };
    const state = {
      ...initialState,
      value: {
        ...initialState.value,
        authLoginData: {
          token: "token",
          data: { organizations: [organization] },
        } as any,
      },
    };

    const result = reducer(
      state as any,
      addOrModifyOrgAssociationByOrgId({
        organization: 1,
        name: "New name",
        role: "ADMIN",
      }),
    );

    expect(result.value.authLoginData?.data.organizations).toEqual([
      { organization: 1, name: "Old name", role: "ADMIN" },
    ]);
  });

  it("adds an organization association when its ID is not present", () => {
    const organizations = [
      { organization: 1, name: "Alpha", role: "USER" as UserRole },
    ];
    const state = {
      ...initialState,
      value: {
        ...initialState.value,
        authLoginData: { token: "token", data: { organizations } } as any,
      },
    };

    const result = reducer(
      state as any,
      addOrModifyOrgAssociationByOrgId({
        organization: 2,
        name: "Beta",
        role: "ADMIN",
      }),
    );

    expect(result.value.authLoginData?.data.organizations).toEqual([
      ...organizations,
      { organization: 2, name: "Beta", role: "ADMIN" },
    ]);
  });

  it("does not add an organization association without an authenticated user", () => {
    expect(
      reducer(
        initialState,
        addOrModifyOrgAssociationByOrgId({
          organization: 1,
          name: "Alpha",
          role: "ADMIN",
        }),
      ),
    ).toEqual(initialState);
  });

  it("logout reducer updates state correctly", async () => {
    const authLoginData = null as any;
    const organization = null as any;
    LocalStorageManager.removeAuthData = jest.fn();
    expect(
      reducer(
        {
          ...initialState,
          value: {
            ...initialState.value,
            authLoginData: "authLoginData",
            organization: "organization",
          },
        } as any,
        logout(),
      ),
    ).toEqual({
      ...initialState,
      value: { ...initialState.value, authLoginData, organization },
    });
    expect(LocalStorageManager.removeAuthData).toHaveBeenCalled();
  });

  it("changeOrganization reducer updates state correctly", async () => {
    const organization = "organization";
    UserManager.getOrganization = jest.fn().mockReturnValue(organization);
    expect(
      reducer(
        {
          ...initialState,
          value: { ...initialState.value, authLoginData: "authLoginData" },
        } as any,
        changeOrganization(1),
      ),
    ).toEqual({
      ...initialState,
      value: {
        ...initialState.value,
        organization,
        authLoginData: "authLoginData",
      },
    });
    expect(UserManager.getOrganization).toHaveBeenCalledWith(
      "authLoginData",
      1,
    );

    UserManager.getOrganization = jest.fn().mockReturnValue(null);
    expect(
      reducer(
        {
          ...initialState,
          value: {
            ...initialState.value,
            organization,
            authLoginData: "authLoginData",
          },
        } as any,
        changeOrganization(1),
      ),
    ).toEqual({
      ...initialState,
      value: {
        ...initialState.value,
        organization,
        authLoginData: "authLoginData",
      },
    });
    expect(UserManager.getOrganization).toHaveBeenCalledWith(
      "authLoginData",
      1,
    );
  });

  it("changeOrganizationName reducer updates state correctly", async () => {
    const organization = "organization";
    UserManager.getOrganizationByName = jest.fn().mockReturnValue(organization);
    expect(
      reducer(
        {
          ...initialState,
          value: { ...initialState.value, authLoginData: "authLoginData" },
        } as any,
        changeOrganizationName("organizationName"),
      ),
    ).toEqual({
      ...initialState,
      value: {
        ...initialState.value,
        organization,
        authLoginData: "authLoginData",
      },
    });
    expect(UserManager.getOrganizationByName).toHaveBeenCalledWith(
      "authLoginData",
      "organizationName",
    );

    UserManager.getOrganizationByName = jest.fn().mockReturnValue(null);
    expect(
      reducer(
        {
          ...initialState,
          value: {
            ...initialState.value,
            organization,
            authLoginData: "authLoginData",
          },
        } as any,
        changeOrganizationName("organizationName"),
      ),
    ).toEqual({
      ...initialState,
      value: {
        ...initialState.value,
        organization,
        authLoginData: "authLoginData",
      },
    });
    expect(UserManager.getOrganizationByName).toHaveBeenCalledWith(
      "authLoginData",
      "organizationName",
    );
  });

  it("deleteOrgAssociationByOrgId removes the association and selects another organization", () => {
    const organizations = [
      { organization: 1, name: "Alpha", role: "ADMIN" },
      { organization: 2, name: "Beta", role: "USER" },
    ];
    const state = {
      ...initialState,
      value: {
        ...initialState.value,
        authLoginData: { data: { organizations } } as any,
        organization: organizations[0],
      },
    };
    SecureStorageManager.setUserRole = jest.fn();
    SecureStorageManager.removeUserRole = jest.fn();

    const result = reducer(state as any, deleteOrgAssociationByOrgId(1));

    expect(result.value.authLoginData?.data.organizations).toEqual([
      organizations[1],
    ]);
    expect(result.value.organization).toEqual(organizations[1]);
    expect(SecureStorageManager.setUserRole).toHaveBeenCalledWith(
      organizations[1],
    );
    expect(SecureStorageManager.removeUserRole).not.toHaveBeenCalled();
  });

  it("deleteOrgAssociationByOrgId clears the selected organization when no associations remain", () => {
    const organization = { organization: 1, name: "Alpha", role: "ADMIN" };
    const state = {
      ...initialState,
      value: {
        ...initialState.value,
        authLoginData: { data: { organizations: [organization] } } as any,
        organization,
      },
    };
    SecureStorageManager.removeUserRole = jest.fn();

    const result = reducer(state as any, deleteOrgAssociationByOrgId(1));

    expect(result.value.authLoginData?.data.organizations).toEqual([]);
    expect(result.value.organization).toBeNull();
    expect(SecureStorageManager.removeUserRole).toHaveBeenCalled();
    expect(SecureStorageManager.setUserRole).not.toHaveBeenCalled();
  });

  it("deleteOrgAssociationByOrgId leaves the selected organization unchanged when deleting another association", () => {
    const organizations = [
      { organization: 1, name: "Alpha", role: "ADMIN" },
      { organization: 2, name: "Beta", role: "USER" },
    ];
    const state = {
      ...initialState,
      value: {
        ...initialState.value,
        authLoginData: { data: { organizations } } as any,
        organization: organizations[1],
      },
    };
    SecureStorageManager.setUserRole = jest.fn();
    SecureStorageManager.removeUserRole = jest.fn();

    const result = reducer(state as any, deleteOrgAssociationByOrgId(1));

    expect(result.value.authLoginData?.data.organizations).toEqual([
      organizations[1],
    ]);
    expect(result.value.organization).toEqual(organizations[1]);
    expect(SecureStorageManager.setUserRole).not.toHaveBeenCalled();
    expect(SecureStorageManager.removeUserRole).not.toHaveBeenCalled();
  });

  it("deleteOrgAssociationByOrgId does nothing without auth data or a matching association", () => {
    expect(reducer(initialState, deleteOrgAssociationByOrgId(1))).toEqual(
      initialState,
    );

    const organization = { organization: 2, name: "Beta", role: "USER" };
    const state = {
      ...initialState,
      value: {
        ...initialState.value,
        authLoginData: { data: { organizations: [organization] } } as any,
        organization,
      },
    };

    expect(reducer(state as any, deleteOrgAssociationByOrgId(1))).toEqual(
      state,
    );
  });

  it("setLoading reducer updates state correctly", async () => {
    const loading = "loading";
    expect(reducer(initialState, setLoading(loading))).toEqual({
      ...initialState,
      loading,
      value: { ...initialState.value },
    });
  });

  it("setLoginFailure reducer updates state correctly", async () => {
    const loginFailure = "loginFailure";
    expect(reducer(initialState, setLoginFailure(loginFailure))).toEqual({
      ...initialState,
      value: { ...initialState.value, loginFailure },
    });
  });
});

describe("selectors", () => {
  const initialState = {
    loading: "loading",
    value: {
      organization: {
        role: "USER",
        name: "organizationName",
        organization: 1,
      },
      authLoginData: {
        token: "token",
        data: {
          name: "name",
          email: "email",
          super_user: false,
        },
        expires_at: "expires_at",
      },
      loginFailure: "loginFailure",
    },
  };
  const state = {
    user: initialState,
    rsu: { loading: false },
    config: { loading: false },
  } as any;

  it("selectors return the correct value", async () => {
    expect(selectAuthLoginData(state)).toEqual(
      initialState.value.authLoginData,
    );
    expect(selectToken(state)).toEqual("token");
    expect(selectIsSuperUser(state)).toEqual(false);
    expect(selectRole(state)).toEqual("USER");
    expect(selectOrganizationName(state)).toEqual("organizationName");
    expect(selectOrganizationId(state)).toEqual(1);
    expect(selectName(state)).toEqual("name");
    expect(selectEmail(state)).toEqual("email");
    expect(selectSuperUser(state)).toEqual(false);
    expect(selectTokenExpiration(state)).toEqual("expires_at");
    expect(selectLoginFailure(state)).toEqual("loginFailure");
    expect(selectLoading(state)).toEqual("loading");
    expect(selectIsUserOrAbove(state)).toEqual(true);
    expect(selectIsOperatorOrAbove(state)).toEqual(false);
    expect(selectIsAdminOrAbove(state)).toEqual(false);
  });

  it("loadingGlobal selector returns the correct value", async () => {
    const loadingState = {
      user: { loading: false },
      rsu: { loading: false },
      config: { loading: false },
      abcdefg: { loading: false },
    } as any;
    expect(selectLoadingGlobal(loadingState)).toEqual(false);
    expect(
      selectLoadingGlobal({ ...loadingState, user: { loading: true } }),
    ).toEqual(true);
  });
});

describe("user roles", () => {
  it("not super user, role user", async () => {
    const initialState = {
      value: {
        organization: {
          role: "USER",
        },
        authLoginData: {
          data: {
            super_user: false,
          },
        },
      },
    };
    const state = { user: initialState } as any;

    expect(selectIsSuperUser(state)).toEqual(false);
    expect(selectIsUserOrAbove(state)).toEqual(true);
    expect(selectIsOperatorOrAbove(state)).toEqual(false);
    expect(selectIsAdminOrAbove(state)).toEqual(false);
  });

  it("not super user, role operator lowercase", async () => {
    const initialState = {
      value: {
        organization: {
          role: "operator",
        },
        authLoginData: {
          data: {
            super_user: false,
          },
        },
      },
    };
    const state = { user: initialState } as any;

    expect(selectIsSuperUser(state)).toEqual(false);
    expect(selectIsUserOrAbove(state)).toEqual(true);
    expect(selectIsOperatorOrAbove(state)).toEqual(true);
    expect(selectIsAdminOrAbove(state)).toEqual(false);
  });

  it("not super user, role admin mixed case", async () => {
    const initialState = {
      value: {
        organization: {
          role: "Admin",
        },
        authLoginData: {
          data: {
            super_user: false,
          },
        },
      },
    };
    const state = { user: initialState } as any;

    expect(selectIsSuperUser(state)).toEqual(false);
    expect(selectIsUserOrAbove(state)).toEqual(true);
    expect(selectIsOperatorOrAbove(state)).toEqual(true);
    expect(selectIsAdminOrAbove(state)).toEqual(true);
  });

  it("yes super role user", async () => {
    const initialState = {
      value: {
        organization: {
          role: "USER",
        },
        authLoginData: {
          data: {
            super_user: true,
          },
        },
      },
    };
    const state = { user: initialState } as any;

    expect(selectIsSuperUser(state)).toEqual(true);
    expect(selectIsUserOrAbove(state)).toEqual(true);
    expect(selectIsOperatorOrAbove(state)).toEqual(true);
    expect(selectIsAdminOrAbove(state)).toEqual(true);
  });
});
