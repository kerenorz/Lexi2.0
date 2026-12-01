import { setActiveUser } from '@DAL/redux/reducers/activeUserReducer';
import { getExperimentFeatures } from '@DAL/server-requests/experiments';
import { logout } from '@DAL/server-requests/users';
import { Pages } from '@app/App';
import { useConversationsMenu } from '@contexts/ConversationsMenuContext';
import useActiveUser from '@hooks/useActiveUser';
import AccountCircleIcon from '@mui/icons-material/AccountCircle';
import ArrowBackIcon from '@mui/icons-material/ArrowBack';
import ExitToAppOutlinedIcon from '@mui/icons-material/ExitToAppOutlined';
import MenuIcon from '@mui/icons-material/Menu';
import { Box, IconButton, Menu, MenuItem, useMediaQuery } from '@mui/material';
import theme from '@root/Theme';
import { useEffect, useState } from 'react';
import { useDispatch } from 'react-redux';
import { useLocation, useNavigate, useParams } from 'react-router-dom';
import { AppBarText, LogoutButton, StyledAppBar, StyledIconButton, StyledToolBar } from './TopBar.s';

interface TopBarProps {
    setIsOpen: (boolean) => void;
}

const TopBar: React.FC<TopBarProps> = (props) => {
    const { setIsOpen } = props;
    const navigate = useNavigate();
    const location = useLocation();
    const dispatch = useDispatch();
    const { activeUser } = useActiveUser();
    const isMobile = useMediaQuery(theme.breakpoints.down('sm'));
    const isLargerThanLaptop = useMediaQuery(theme.breakpoints.up('xl'));
    const [anchorEl, setAnchorEl] = useState(null);
    const open = Boolean(anchorEl);
    // Conversation History: on a phone the conversations menu opens from here.
    const conversationsMenu = useConversationsMenu();
    const showMenuButton = isMobile && conversationsMenu.isEnabled && /\/e\/.+\/c\/.+/.test(location.pathname);
    // Participant-only options of the open experiment:
    //  - Open Straight to Chat: no welcome page to go back to, so no back arrow.
    //  - Hide Finish Button: no Finish button.
    const { experimentId } = useParams();
    const isParticipant = activeUser?.role === 'participant';
    const [hideBackArrow, setHideBackArrow] = useState(false);
    const [hideFinish, setHideFinish] = useState(false);
    useEffect(() => {
        if (!experimentId || !isParticipant) {
            setHideBackArrow(false);
            setHideFinish(false);
            return;
        }
        getExperimentFeatures(experimentId)
            .then((features) => {
                setHideBackArrow(!!features?.openStraightToChat);
                setHideFinish(!!features?.hideFinishButton);
            })
            .catch(() => {
                setHideBackArrow(false);
                setHideFinish(false);
            });
    }, [experimentId, isParticipant]);
    const isConversationPage = /\/e\/.+\/c\/.+/.test(location.pathname);
    const showFinish = isMobile && isConversationPage && !hideFinish;

    const handleMenu = (event) => {
        setAnchorEl(event.currentTarget);
    };

    const handleClose = () => {
        setAnchorEl(null);
    };

    const handleLogout = async () => {
        try {
            await logout();
        } catch (error) {
            console.log(error);
        }
        dispatch(setActiveUser(null));
        navigate(Pages.GENERAL_LOGIN);
    };

    const logoSize = isLargerThanLaptop ? { width: 142, height: 86 } : { width: 100, height: 60 };

    return (
        <StyledAppBar position="static">
            <StyledToolBar sx={{ height: '8vh', minHeight: '8vh' }}>
                {showFinish ? (
                    <Box display="flex" alignItems="center">
                        {showMenuButton && (
                            <IconButton
                                color="inherit"
                                aria-label="Conversations"
                                onClick={() => conversationsMenu.setIsDrawerOpen(true)}
                            >
                                <MenuIcon />
                            </IconButton>
                        )}
                        <StyledIconButton color="inherit" onClick={() => setIsOpen(true)} style={{}}>
                            <ExitToAppOutlinedIcon />
                            <AppBarText>Finish</AppBarText>
                        </StyledIconButton>
                    </Box>
                ) : (
                    <Box display="flex" alignItems="center">
                        {/* With Finish hidden, the conversations menu takes its place on a phone. */}
                        {showMenuButton && (
                            <IconButton
                                color="inherit"
                                aria-label="Conversations"
                                onClick={() => conversationsMenu.setIsDrawerOpen(true)}
                            >
                                <MenuIcon />
                            </IconButton>
                        )}
                        {isConversationPage && !hideBackArrow && (
                            <IconButton color="inherit" onClick={() => navigate(-1)} style={{ padding: '0px' }}>
                                <ArrowBackIcon />
                            </IconButton>
                        )}
                        <img src="/lexi_logo.png" alt="logo" width={logoSize.width} height={logoSize.height} />
                    </Box>
                )}
                <Box display="flex" gap="20px" alignItems="center">
                    {activeUser && (activeUser.role === 'admin' || activeUser.role === 'user') && (
                        <>
                            <IconButton color="inherit" edge="end" onClick={handleMenu}>
                                <AccountCircleIcon style={{ fontSize: isLargerThanLaptop ? 40 : 30 }} />
                            </IconButton>
                            <Menu
                                id="menu-appbar"
                                anchorEl={anchorEl}
                                anchorOrigin={{
                                    vertical: 'bottom',
                                    horizontal: 'center',
                                }}
                                keepMounted
                                transformOrigin={{
                                    vertical: 'top',
                                    horizontal: 'center',
                                }}
                                open={open}
                                onClose={handleClose}
                                style={{ marginTop: '-1vh' }}
                            >
                                <MenuItem
                                    onClick={() => {
                                        handleClose();
                                        navigate(Pages.ADMIN);
                                    }}
                                >
                                    Admin Panel
                                </MenuItem>
                                <MenuItem onClick={handleLogout} style={{ color: 'red' }}>
                                    Logout
                                </MenuItem>
                            </Menu>
                        </>
                    )}
                    {activeUser && activeUser.role === 'participant' && (
                        <LogoutButton size="small" variant="outlined" onClick={handleLogout}>
                            Logout
                        </LogoutButton>
                    )}
                </Box>
            </StyledToolBar>
        </StyledAppBar>
    );
};

export default TopBar;
